"""Read-only tool registry for the FinnewsHunter meta-agent (contracts C3/C4).

Handlers call the database / service layer directly (never HTTP self-calls)
and replicate the statistics definitions of the existing stocks.py endpoints.

Author: Damon Li
"""

import asyncio
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Callable, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, desc, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.crawl_task import CrawlMode, CrawlTask
from app.models.news import News
from app.models.stock import Stock
from app.services.stock_data_service import FALLBACK_A_SHARE_STOCKS, stock_data_service


class ToolArgs(BaseModel):
    """Base class for tool arguments; unknown fields are rejected."""

    model_config = ConfigDict(extra="forbid")


@dataclass(frozen=True)
class ToolSpec:
    """A single registered meta-agent tool."""

    name: str
    description: str
    args_model: type[BaseModel]
    handler: Callable  # async (ctx, args) -> dict
    level: Literal["read", "write"] = "read"


@dataclass
class ToolContext:
    """Runtime context handed to every tool handler."""

    db: AsyncSession | None = None


def normalize_stock_code(code: str) -> tuple[str, str]:
    """Normalize a stock code to (full_code, short_code) with SH/SZ/BJ prefixes."""
    normalized = str(code or "").strip().upper()
    if normalized.startswith(("SH", "SZ", "BJ")):
        return normalized, normalized[2:]
    if normalized.startswith("6"):
        return f"SH{normalized}", normalized
    return f"SZ{normalized}", normalized


def _stock_codes_filter(full_code: str, short_code: str):
    """Build the shared PostgreSQL ARRAY containment filter for stock news."""
    return text(
        "(stock_codes @> ARRAY[:code1]::varchar[] OR stock_codes @> ARRAY[:code2]::varchar[])"
    ).bindparams(code1=short_code, code2=full_code)


def _require_db(ctx: ToolContext) -> AsyncSession:
    """Return the session or raise a handler-level error when it is missing."""
    if ctx.db is None:
        raise ValueError("database session is required")
    return ctx.db


def _iso(value) -> Optional[str]:
    """Convert a datetime/date value to an ISO string, preserving None."""
    if value is None:
        return None
    isoformat = getattr(value, "isoformat", None)
    return isoformat() if callable(isoformat) else str(value)


async def _lookup_stock_name(
    ctx: ToolContext, full_code: str, short_code: str
) -> Optional[str]:
    """Best-effort stock name lookup; returns None when not found in the DB."""
    if ctx.db is None:
        return None
    result = await ctx.db.execute(
        select(Stock).where(
            (Stock.code == short_code) | (Stock.full_code == full_code)
        )
    )
    stock = result.scalar_one_or_none()
    return stock.name if stock else None


def _news_item(news: News, content_limit: int = 500) -> dict:
    """Serialize a News row the same way the stock news endpoint does."""
    content = news.content or ""
    if len(content) > content_limit:
        content = content[:content_limit] + "..."
    return {
        "id": news.id,
        "title": news.title,
        "content": content,
        "url": news.url,
        "source": news.source,
        "publish_time": _iso(news.publish_time),
        "sentiment_score": news.sentiment_score,
    }


class ResolveStockArgs(ToolArgs):
    """Arguments for resolve_stock."""

    keyword: str = Field(min_length=1, max_length=64)


class StockCodeArgs(ToolArgs):
    """Shared single stock_code argument."""

    stock_code: str = Field(min_length=1, max_length=20)


class GetKlineArgs(StockCodeArgs):
    """Arguments for get_kline. Daily qfq bars only."""

    limit: int = Field(default=60, ge=5, le=120)


class CountStockNewsArgs(StockCodeArgs):
    """Arguments for count_stock_news."""

    days: int = Field(default=30, ge=1, le=365)


class ListStockNewsArgs(StockCodeArgs):
    """Arguments for list_stock_news."""

    limit: int = Field(default=10, ge=1, le=50)
    sentiment: Optional[Literal["positive", "negative", "neutral"]] = None
    days: Optional[int] = Field(default=None, ge=1, le=365)


class GetSentimentTrendArgs(StockCodeArgs):
    """Arguments for get_sentiment_trend."""

    days: int = Field(default=30, ge=1, le=180)


class SearchNewsArgs(ToolArgs):
    """Arguments for search_news."""

    keyword: str = Field(min_length=1, max_length=64)
    limit: int = Field(default=10, ge=1, le=50)


class GetNewsDetailArgs(ToolArgs):
    """Arguments for get_news_detail."""

    news_id: int = Field(ge=1)


class TriggerTargetedCrawlArgs(StockCodeArgs):
    """Arguments for trigger_targeted_crawl."""

    stock_name: Optional[str] = Field(default=None, max_length=64)
    days: int = Field(default=30, ge=1, le=90)


class TriggerRealtimeCrawlArgs(ToolArgs):
    """Arguments for trigger_realtime_crawl."""

    source: str = Field(default="sina", min_length=1, max_length=32)
    force_refresh: bool = False


class AnalyzeNewsSentimentArgs(ToolArgs):
    """Arguments for analyze_news_sentiment."""

    news_id: int = Field(ge=1)


class BatchAnalyzeStockNewsArgs(StockCodeArgs):
    """Arguments for batch_analyze_stock_news."""

    limit: int = Field(default=5, ge=1, le=20)
    only_unanalyzed: bool = True


async def _resolve_stock(ctx: ToolContext, args: ResolveStockArgs) -> dict:
    """Resolve a stock name or code keyword to at most five candidates."""
    keyword = args.keyword.strip()
    upper = keyword.upper()
    if ctx.db is not None:
        if upper.startswith(("SH", "SZ", "BJ")):
            full_candidate, bare_candidate = upper, upper[2:]
        else:
            full_candidate, bare_candidate = normalize_stock_code(keyword)[0], upper
        result = await ctx.db.execute(
            select(Stock)
            .where(
                or_(
                    Stock.full_code == full_candidate,
                    Stock.code == bare_candidate,
                    Stock.name.ilike(f"%{keyword}%"),
                    Stock.name == keyword,
                )
            )
            .limit(5)
        )
        stocks = result.scalars().all()
        if stocks:
            candidates = []
            for stock in stocks:
                full_code = stock.full_code or normalize_stock_code(stock.code)[0]
                candidates.append(
                    {
                        "code": full_code,
                        "name": stock.name,
                        "market": stock.market or full_code[:2],
                    }
                )
            return {"candidates": candidates}
    upper_keyword = upper
    candidates = []
    for item in FALLBACK_A_SHARE_STOCKS:
        name = item.get("name", "")
        full_code = item.get("full_code", "")
        code = item.get("code", "")
        if (
            keyword in name
            or upper_keyword == full_code.upper()
            or upper_keyword == code.upper()
        ):
            candidates.append(
                {
                    "code": full_code or normalize_stock_code(code)[0],
                    "name": name,
                    "market": item.get("market") or full_code[:2],
                }
            )
        if len(candidates) >= 5:
            break
    return {"candidates": candidates}


async def _get_stock_overview(ctx: ToolContext, args: StockCodeArgs) -> dict:
    """Return stock overview statistics replicating GET /stocks/{code}."""
    db = _require_db(ctx)
    full_code, short_code = normalize_stock_code(args.stock_code)
    stock_codes_filter = _stock_codes_filter(full_code, short_code)
    stock_name = await _lookup_stock_name(ctx, full_code, short_code)

    total_news = (
        await db.execute(
            select(func.count(News.id)).where(stock_codes_filter)
        )
    ).scalar() or 0
    analyzed_news = (
        await db.execute(
            select(func.count(News.id)).where(
                and_(stock_codes_filter, News.sentiment_score.isnot(None))
            )
        )
    ).scalar() or 0
    avg_sentiment = (
        await db.execute(
            select(func.avg(News.sentiment_score)).where(
                and_(stock_codes_filter, News.sentiment_score.isnot(None))
            )
        )
    ).scalar()

    seven_days_ago = datetime.utcnow() - timedelta(days=7)
    recent_sentiment = (
        await db.execute(
            select(func.avg(News.sentiment_score)).where(
                and_(
                    stock_codes_filter,
                    News.sentiment_score.isnot(None),
                    News.publish_time >= seven_days_ago,
                )
            )
        )
    ).scalar()

    if avg_sentiment is not None and recent_sentiment is not None:
        diff = recent_sentiment - avg_sentiment
        if diff > 0.1:
            sentiment_trend = "up"
        elif diff < -0.1:
            sentiment_trend = "down"
        else:
            sentiment_trend = "stable"
    else:
        sentiment_trend = "stable"

    last_news_time = (
        await db.execute(
            select(News.publish_time)
            .where(stock_codes_filter)
            .order_by(desc(News.publish_time))
            .limit(1)
        )
    ).scalar()

    return {
        "code": full_code,
        "name": stock_name,
        "total_news": total_news,
        "analyzed_news": analyzed_news,
        "avg_sentiment": round(float(avg_sentiment), 3)
        if avg_sentiment is not None
        else None,
        "recent_sentiment": round(float(recent_sentiment), 3)
        if recent_sentiment is not None
        else None,
        "sentiment_trend": sentiment_trend,
        "last_news_time": _iso(last_news_time),
    }


async def _count_stock_news(ctx: ToolContext, args: CountStockNewsArgs) -> dict:
    """Count stock-related news overall and within several time windows."""
    db = _require_db(ctx)
    full_code, short_code = normalize_stock_code(args.stock_code)
    stock_codes_filter = _stock_codes_filter(full_code, short_code)
    stock_name = await _lookup_stock_name(ctx, full_code, short_code)
    now = datetime.utcnow()

    total_all = (
        await db.execute(
            select(func.count(News.id)).where(stock_codes_filter)
        )
    ).scalar() or 0
    analyzed_count = (
        await db.execute(
            select(func.count(News.id)).where(
                and_(stock_codes_filter, News.sentiment_score.isnot(None))
            )
        )
    ).scalar() or 0
    last_7d = (
        await db.execute(
            select(func.count(News.id)).where(
                and_(
                    stock_codes_filter,
                    News.publish_time >= now - timedelta(days=7),
                )
            )
        )
    ).scalar() or 0
    last_30d = (
        await db.execute(
            select(func.count(News.id)).where(
                and_(
                    stock_codes_filter,
                    News.publish_time >= now - timedelta(days=30),
                )
            )
        )
    ).scalar() or 0
    window_count = (
        await db.execute(
            select(func.count(News.id)).where(
                and_(
                    stock_codes_filter,
                    News.publish_time >= now - timedelta(days=args.days),
                )
            )
        )
    ).scalar() or 0
    latest_publish_time = (
        await db.execute(
            select(News.publish_time)
            .where(stock_codes_filter)
            .order_by(desc(News.publish_time))
            .limit(1)
        )
    ).scalar()

    return {
        "code": full_code,
        "name": stock_name,
        "days": args.days,
        "total_all": total_all,
        "analyzed_count": analyzed_count,
        "last_7d": last_7d,
        "last_30d": last_30d,
        "window_count": window_count,
        "latest_publish_time": _iso(latest_publish_time),
    }


async def _list_stock_news(ctx: ToolContext, args: ListStockNewsArgs) -> dict:
    """List stock-related news newest first, with optional sentiment/day filters."""
    db = _require_db(ctx)
    full_code, short_code = normalize_stock_code(args.stock_code)
    query = select(News).where(_stock_codes_filter(full_code, short_code))
    if args.sentiment == "positive":
        query = query.where(News.sentiment_score > 0.1)
    elif args.sentiment == "negative":
        query = query.where(News.sentiment_score < -0.1)
    elif args.sentiment == "neutral":
        query = query.where(
            and_(
                News.sentiment_score >= -0.1,
                News.sentiment_score <= 0.1,
            )
        )
    if args.days is not None:
        query = query.where(
            News.publish_time >= datetime.utcnow() - timedelta(days=args.days)
        )
    query = query.order_by(desc(News.publish_time)).limit(args.limit)
    result = await db.execute(query)
    news_list = result.scalars().all()
    return {
        "code": full_code,
        "news": [_news_item(news) for news in news_list],
    }


async def _get_sentiment_trend(
    ctx: ToolContext, args: GetSentimentTrendArgs
) -> dict:
    """Return daily sentiment aggregates replicating the sentiment-trend endpoint."""
    db = _require_db(ctx)
    full_code, short_code = normalize_stock_code(args.stock_code)
    start_date = datetime.utcnow() - timedelta(days=args.days)
    query = text("""
        SELECT
            DATE(publish_time) as date,
            AVG(sentiment_score) as avg_sentiment,
            COUNT(*) as news_count,
            SUM(CASE WHEN sentiment_score > 0.1 THEN 1 ELSE 0 END) as positive_count,
            SUM(CASE WHEN sentiment_score < -0.1 THEN 1 ELSE 0 END) as negative_count,
            SUM(CASE WHEN sentiment_score >= -0.1 AND sentiment_score <= 0.1 THEN 1 ELSE 0 END) as neutral_count
        FROM news
        WHERE (
            :short_code = ANY(stock_codes)
            OR :full_code = ANY(stock_codes)
        )
        AND publish_time >= :start_date
        AND sentiment_score IS NOT NULL
        GROUP BY DATE(publish_time)
        ORDER BY date ASC
    """)
    result = await db.execute(
        query,
        {
            "short_code": short_code,
            "full_code": full_code,
            "start_date": start_date,
        },
    )
    rows = result.fetchall()
    trend = []
    for row in rows:
        trend.append(
            {
                "date": _iso(row.date) or "",
                "avg_sentiment": round(float(row.avg_sentiment), 3)
                if row.avg_sentiment is not None
                else 0,
                "news_count": int(row.news_count or 0),
                "positive_count": int(row.positive_count or 0),
                "negative_count": int(row.negative_count or 0),
                "neutral_count": int(row.neutral_count or 0),
            }
        )
    return {"code": full_code, "days": args.days, "trend": trend[:180]}


async def _search_news(ctx: ToolContext, args: SearchNewsArgs) -> dict:
    """Search news by keyword against title and content."""
    db = _require_db(ctx)
    pattern = f"%{args.keyword}%"
    result = await db.execute(
        select(News)
        .where(or_(News.title.ilike(pattern), News.content.ilike(pattern)))
        .order_by(desc(News.publish_time))
        .limit(args.limit)
    )
    news_list = result.scalars().all()
    return {
        "keyword": args.keyword,
        "news": [_news_item(news) for news in news_list],
    }


async def _get_news_detail(ctx: ToolContext, args: GetNewsDetailArgs) -> dict:
    """Return a single news detail with sentiment and content capped at 2000 chars."""
    db = _require_db(ctx)
    result = await db.execute(select(News).where(News.id == args.news_id))
    news = result.scalar_one_or_none()
    if news is None:
        return {"found": False, "news_id": args.news_id, "news": None}
    return {
        "found": True,
        "news_id": args.news_id,
        "news": _news_item(news, content_limit=2000),
    }


async def _get_realtime_quote(ctx: ToolContext, args: StockCodeArgs) -> dict:
    """Return the realtime quote from the stock data service for a full code."""
    full_code, _short_code = normalize_stock_code(args.stock_code)
    quote = await stock_data_service.get_realtime_quote(full_code)
    return {"code": full_code, "quote": quote}


def _kline_number(value: Any, digits: int = 2) -> Optional[float]:
    """Round a kline numeric field; None when the value is not a number."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return round(float(value), digits)


async def _get_kline(ctx: ToolContext, args: GetKlineArgs) -> dict:
    """Return a compact daily qfq price/volume summary, never the full bar list."""
    full_code, _short_code = normalize_stock_code(args.stock_code)
    bars = await stock_data_service.get_kline_data(
        full_code, period="daily", limit=args.limit, adjust="qfq"
    )
    if not bars:
        return {
            "code": full_code,
            "period": "daily",
            "adjust": "qfq",
            "bars": 0,
            "latest": None,
        }
    first = bars[0] if isinstance(bars[0], dict) else {}
    latest = bars[-1] if isinstance(bars[-1], dict) else {}
    volumes = [
        int(bar.get("volume") or 0)
        for bar in bars
        if isinstance(bar, dict)
    ]
    avg_volume = int(sum(volumes) / len(volumes)) if volumes else 0
    first_close = _kline_number(first.get("close"), 4)
    last_close = _kline_number(latest.get("close"), 4)
    window_change = None
    if first_close and last_close is not None:
        window_change = round((last_close - first_close) / first_close * 100, 2)
    latest_volume = int(latest.get("volume") or 0) if isinstance(latest.get("volume"), (int, float)) else 0
    return {
        "code": full_code,
        "period": "daily",
        "adjust": "qfq",
        "bars": len(bars),
        "start": first.get("date"),
        "end": latest.get("date"),
        "latest": {
            "date": latest.get("date"),
            "open": _kline_number(latest.get("open")),
            "high": _kline_number(latest.get("high")),
            "low": _kline_number(latest.get("low")),
            "close": _kline_number(latest.get("close")),
            "volume": latest_volume,
            "change_percent": _kline_number(latest.get("change_percent")),
        },
        "window_change_percent": window_change,
        "avg_volume": avg_volume,
        "latest_volume_vs_avg": round(latest_volume / avg_volume, 2) if avg_volume else None,
    }


async def _get_targeted_crawl_status(ctx: ToolContext, args: StockCodeArgs) -> dict:
    """Return the latest targeted crawl task for a stock, or idle when none."""
    db = _require_db(ctx)
    full_code, _short_code = normalize_stock_code(args.stock_code)
    result = await db.execute(
        select(CrawlTask)
        .where(
            and_(
                CrawlTask.mode == CrawlMode.TARGETED,
                text("config->>'stock_code' = :stock_code").bindparams(
                    stock_code=full_code
                ),
            )
        )
        .order_by(desc(CrawlTask.created_at))
        .limit(1)
    )
    task = result.scalar_one_or_none()
    if task is None:
        return {"status": "idle"}
    status = task.status
    status_text = status.value if hasattr(status, "value") else str(status)
    return {
        "task_id": task.id,
        "status": status_text,
        "crawled_count": task.crawled_count,
        "saved_count": task.saved_count,
        "started_at": _iso(task.started_at),
        "completed_at": _iso(task.completed_at),
        "error_message": task.error_message,
    }


async def _trigger_targeted_crawl(
    ctx: ToolContext, args: TriggerTargetedCrawlArgs
) -> dict:
    """Start (or reuse) a targeted crawl via the shared stocks helper."""
    full_code, short_code = normalize_stock_code(args.stock_code)
    stock_name = (args.stock_name or "").strip() or None
    if not stock_name:
        stock_name = await _lookup_stock_name(ctx, full_code, short_code) or full_code
    db = _require_db(ctx)
    # Delayed import: stocks.py must never be imported at tools import time.
    from app.api.v1.stocks import start_targeted_crawl_for_stock

    return await start_targeted_crawl_for_stock(db, full_code, stock_name, args.days)


def _enqueue_realtime_crawl(source: str, force_refresh: bool) -> str:
    """Enqueue the realtime crawl celery task and return its celery task id."""
    from app.tasks.crawl_tasks import realtime_crawl_task

    task = realtime_crawl_task.apply_async(args=(source, force_refresh))
    return task.id


async def _trigger_realtime_crawl(
    ctx: ToolContext, args: TriggerRealtimeCrawlArgs
) -> dict:
    """Trigger a realtime crawl through the isolated enqueue point."""
    celery_task_id = _enqueue_realtime_crawl(args.source, args.force_refresh)
    return {"celery_task_id": celery_task_id, "source": args.source}


async def _analyze_news_sentiment(
    ctx: ToolContext, args: AnalyzeNewsSentimentArgs
) -> dict:
    """Run sentiment analysis for one news item via the analysis service."""
    db = _require_db(ctx)
    from app.services.analysis_service import get_analysis_service

    result = await get_analysis_service().analyze_news(args.news_id, db)
    # AnalysisService.analyze_news commits on success and rolls back on
    # failure internally, so the handler must not commit again.
    if not result.get("success"):
        return {
            "news_id": args.news_id,
            "success": False,
            "error": result.get("error") or "analysis failed",
        }
    return {
        "news_id": result.get("news_id", args.news_id),
        "sentiment": result.get("sentiment"),
        "sentiment_score": result.get("sentiment_score"),
        "confidence": result.get("confidence"),
        "summary": str(result.get("summary") or "")[:300],
        "success": True,
    }


async def _batch_analyze_stock_news(
    ctx: ToolContext, args: BatchAnalyzeStockNewsArgs
) -> dict:
    """Analyze up to ``limit`` stock news items serially, one session each."""
    db = _require_db(ctx)
    full_code, short_code = normalize_stock_code(args.stock_code)
    query = (
        select(News.id)
        .where(_stock_codes_filter(full_code, short_code))
        .order_by(desc(News.publish_time))
        .limit(args.limit)
    )
    if args.only_unanalyzed:
        query = query.where(News.sentiment_score.is_(None))
    result = await db.execute(query)
    news_ids = list(result.scalars().all())

    from app.core.database import AsyncSessionLocal
    from app.services.analysis_service import get_analysis_service

    service = get_analysis_service()
    results: list[dict] = []
    succeeded = 0
    failed = 0
    # Serial execution caps LLM concurrency and avoids provider rate limits;
    # each item uses a fresh session like the batch analysis endpoint.
    for news_id in news_ids:
        try:
            async with AsyncSessionLocal() as task_db:
                # The analysis service commits internally on success.
                outcome = await service.analyze_news(news_id, task_db)
            if outcome.get("success"):
                succeeded += 1
                results.append(
                    {
                        "news_id": news_id,
                        "success": True,
                        "sentiment": outcome.get("sentiment"),
                    }
                )
            else:
                failed += 1
                results.append(
                    {
                        "news_id": news_id,
                        "success": False,
                        "error": outcome.get("error") or "analysis failed",
                    }
                )
        except Exception as exc:
            failed += 1
            results.append(
                {"news_id": news_id, "success": False, "error": str(exc)[:200]}
            )
    return {
        "requested": len(news_ids),
        "succeeded": succeeded,
        "failed": failed,
        "results": results,
    }


async def _start_quick_analysis(ctx: ToolContext, args: StockCodeArgs) -> dict:
    """Run a single-pass quick analysis from debate context and latest titles."""
    full_code, short_code = normalize_stock_code(args.stock_code)
    stock_name = await _lookup_stock_name(ctx, full_code, short_code) or full_code

    titles: list[str] = []
    if ctx.db is not None:
        result = await ctx.db.execute(
            select(News.title)
            .where(_stock_codes_filter(full_code, short_code))
            .order_by(desc(News.publish_time))
            .limit(5)
        )
        titles = [title for title in result.scalars().all() if title]

    summary = ""
    try:
        debate_context = await stock_data_service.get_debate_context(full_code)
        summary = (debate_context or {}).get("summary", "") or ""
    except Exception:
        summary = ""

    news_text = "\n".join(f"- {title}" for title in titles) or "暂无相关新闻标题"
    prompt = (
        f"请对 {stock_name}({full_code}) 进行快速投资分析。\n\n"
        f"背景资料:\n{summary or '暂无额外数据'}\n\n"
        f"相关新闻:\n{news_text}\n\n"
        "请快速给出：\n"
        "1. 核心观点（一句话）\n"
        "2. 看多因素（3点）\n"
        "3. 看空因素（3点）\n"
        "4. 投资建议（买入/持有/卖出）\n"
        "5. 风险提示"
    )

    from app.meta_agent.loop import collect_provider_text
    from app.services.llm_service import get_llm_provider

    provider = get_llm_provider()
    messages = [
        {"role": "system", "content": "你是一位专业的股票分析师，擅长快速分析和决策。"},
        {"role": "user", "content": prompt},
    ]
    text = await asyncio.wait_for(
        asyncio.to_thread(collect_provider_text, provider, messages),
        timeout=180,
    )
    return {"code": full_code, "analysis": text[:3000]}


REGISTRY: dict[str, ToolSpec] = {
    "resolve_stock": ToolSpec(
        name="resolve_stock",
        description=(
            "按名称或代码查找股票，返回候选列表（code 为带前缀完整代码）。"
            "名称不确定时先用本工具落地代码，不要凭记忆写代码。"
        ),
        args_model=ResolveStockArgs,
        handler=_resolve_stock,
        level="read",
    ),
    "get_stock_overview": ToolSpec(
        name="get_stock_overview",
        description="查询个股概览统计：新闻总量、已分析数、平均/近7天情感、情感趋势与最新新闻时间。",
        args_model=StockCodeArgs,
        handler=_get_stock_overview,
        level="read",
    ),
    "count_stock_news": ToolSpec(
        name="count_stock_news",
        description=(
            "统计个股关联新闻数量：总量、已分析数、近7天、近30天、指定天数窗口数量及最新发布时间。"
            "回答时必须写明时间窗。"
        ),
        args_model=CountStockNewsArgs,
        handler=_count_stock_news,
        level="read",
    ),
    "list_stock_news": ToolSpec(
        name="list_stock_news",
        description="列出个股关联新闻（按发布时间倒序），可按情感倾向与最近天数筛选。",
        args_model=ListStockNewsArgs,
        handler=_list_stock_news,
        level="read",
    ),
    "get_sentiment_trend": ToolSpec(
        name="get_sentiment_trend",
        description="查询个股每日情感趋势：每日平均情感分及正面/负面/中性计数。",
        args_model=GetSentimentTrendArgs,
        handler=_get_sentiment_trend,
        level="read",
    ),
    "search_news": ToolSpec(
        name="search_news",
        description="按关键词搜索新闻标题与正文，返回最新在前的新闻列表。",
        args_model=SearchNewsArgs,
        handler=_search_news,
        level="read",
    ),
    "get_news_detail": ToolSpec(
        name="get_news_detail",
        description="按新闻 ID 查询单条新闻详情（含情感分，正文截取前 2000 字）。",
        args_model=GetNewsDetailArgs,
        handler=_get_news_detail,
        level="read",
    ),
    "get_realtime_quote": ToolSpec(
        name="get_realtime_quote",
        description="查询个股实时行情（可能为空，为空时如实说明暂无行情）。",
        args_model=StockCodeArgs,
        handler=_get_realtime_quote,
        level="read",
    ),
    "get_kline": ToolSpec(
        name="get_kline",
        description=(
            "查询个股日线价量（前复权）：区间起止、最新开高低收、涨跌幅、均量，"
            "以及最新成交量相对均量。实时行情为空或用户要走势/量能时用本工具；"
            "bars 为 0 时如实说明暂无 K 线，不要编造价格。"
        ),
        args_model=GetKlineArgs,
        handler=_get_kline,
        level="read",
    ),
    "get_targeted_crawl_status": ToolSpec(
        name="get_targeted_crawl_status",
        description="查询个股最近一次定向爬取任务状态；无任务时返回 idle。",
        args_model=StockCodeArgs,
        handler=_get_targeted_crawl_status,
        level="read",
    ),
    "trigger_targeted_crawl": ToolSpec(
        name="trigger_targeted_crawl",
        description="为个股触发一次定向爬取（写操作，须用户确认）。已有运行中任务则返回既有任务。",
        args_model=TriggerTargetedCrawlArgs,
        handler=_trigger_targeted_crawl,
        level="write",
    ),
    "trigger_realtime_crawl": ToolSpec(
        name="trigger_realtime_crawl",
        description="触发一次实时新闻刷新爬取（写操作，须用户确认）。",
        args_model=TriggerRealtimeCrawlArgs,
        handler=_trigger_realtime_crawl,
        level="write",
    ),
    "analyze_news_sentiment": ToolSpec(
        name="analyze_news_sentiment",
        description="对单条新闻执行情感分析并返回情感、分数与置信度（写操作，须用户确认）。",
        args_model=AnalyzeNewsSentimentArgs,
        handler=_analyze_news_sentiment,
        level="write",
    ),
    "batch_analyze_stock_news": ToolSpec(
        name="batch_analyze_stock_news",
        description="批量分析个股新闻情感（写操作，须用户确认），默认只分析未分析新闻。",
        args_model=BatchAnalyzeStockNewsArgs,
        handler=_batch_analyze_stock_news,
        level="write",
    ),
    "start_quick_analysis": ToolSpec(
        name="start_quick_analysis",
        description="对个股做一次快速分析（写操作，须用户确认），返回核心观点/多空/建议/风险五段分析。",
        args_model=StockCodeArgs,
        handler=_start_quick_analysis,
        level="write",
    ),
}
