"""Unit tests for Sina crawler pagination semantics (issue #11).

The Sina roll page returns the full article list server-side and the
official JS only slices it client-side (40/page). These tests pin the
crawler contract: one list fetch, order-preserving URL dedupe, and real
page slicing for start_page/end_page.

Run with:  PYTHONPATH=backend python -m pytest backend/tests/test_sina_crawler_pagination.py
"""

from __future__ import annotations

from types import SimpleNamespace

from app.tools.crawler_base import NewsItem
from app.tools.sina_crawler import SinaCrawlerTool


def _make_list_html(count: int, duplicates: int = 0) -> str:
    items = "".join(
        f'<li><a href="https://finance.sina.com.cn/stock/2026-12-10/doc-{i:04d}.shtml">'
        f"标题{i}</a></li>"
        for i in range(count)
    )
    dup_items = "".join(
        f'<li><a href="https://finance.sina.com.cn/stock/2026-12-10/doc-{i:04d}.shtml">'
        f"标题{i}</a></li>"
        for i in range(duplicates)
    )
    return f'<html><body><ul id="listcontent">{items}{dup_items}</ul></body></html>'


class _StubCrawler(SinaCrawlerTool):
    """Crawler with network replaced by an in-memory list page."""

    def __init__(self, html: str):
        super().__init__()
        self._html = html
        self.fetch_count = 0

    def _fetch_page(self, url: str):  # noqa: D102 - test stub
        self.fetch_count += 1
        assert url == self.BASE_URL
        return SimpleNamespace(text=self._html, encoding="utf-8")

    def _crawl_news_detail(self, url: str):  # noqa: D102 - test stub
        return NewsItem(title=url.rsplit("/", 1)[-1], content="正文" * 30, url=url, source="sina")


def test_fetch_all_links_dedupes_and_preserves_order() -> None:
    crawler = _StubCrawler(_make_list_html(85, duplicates=5))
    links = crawler._fetch_all_links()
    assert len(links) == 85
    assert links[0].endswith("doc-0000.shtml")
    assert links[-1].endswith("doc-0084.shtml")
    assert len(set(links)) == 85


def test_crawl_second_page_returns_items_41_to_80() -> None:
    crawler = _StubCrawler(_make_list_html(85))
    items = crawler.crawl(start_page=2, end_page=2)
    assert len(items) == 40
    assert items[0].url.endswith("doc-0040.shtml")
    assert items[-1].url.endswith("doc-0079.shtml")


def test_crawl_range_fetches_list_once_and_clamps_to_total_pages() -> None:
    crawler = _StubCrawler(_make_list_html(85))
    items = crawler.crawl(start_page=1, end_page=99)
    assert len(items) == 85
    assert crawler.fetch_count == 1
