"""
新浪财经爬虫工具
重构自 legacy_v1/Crawler/crawler_sina.py
"""
import re
import logging
from typing import List, Optional
from datetime import datetime
from bs4 import BeautifulSoup

from .crawler_base import BaseCrawler, NewsItem

logger = logging.getLogger(__name__)


class SinaCrawlerTool(BaseCrawler):
    """
    新浪财经新闻爬虫
    爬取最新滚动新闻页面
    """
    
    # 新浪财经最新滚动新闻页面（2024年后的新URL）
    # 服务端一次返回全部文章（#listcontent），官方 rollnews2025.js 仅在浏览器端
    # 按每页 40 条切片分页（?page=N 不改变服务端返回内容），因此本爬虫在
    # 抓取完整列表后按相同页大小切片，start_page/end_page 才具有真实语义。
    BASE_URL = "https://finance.sina.com.cn/roll/c/56592.shtml"
    PAGE_SIZE = 40
    SOURCE_NAME = "sina"
    
    def __init__(self):
        super().__init__(
            name="sina_finance_crawler",
            description="Crawl financial news from Sina Finance (sina.com.cn)"
        )
        self.min_chinese_ratio = 0.5  # 最小中文比例阈值
    
    def crawl(self, start_page: int = 1, end_page: int = 1) -> List[NewsItem]:
        """
        爬取新浪财经新闻（真实分页）

        Args:
            start_page: 起始页码（从 1 开始，每页 40 条）
            end_page: 结束页码（超出总页数时自动截断）

        Returns:
            新闻列表（按列表页顺序、按 URL 去重）
        """
        start_page = max(1, start_page)
        end_page = max(start_page, end_page)

        all_links = self._fetch_all_links()
        if not all_links:
            return []

        total_pages = (len(all_links) + self.PAGE_SIZE - 1) // self.PAGE_SIZE
        end_page = min(end_page, total_pages)
        selected = all_links[(start_page - 1) * self.PAGE_SIZE : end_page * self.PAGE_SIZE]
        logger.info(
            "Sina list contains %d articles (%d pages); crawling pages %d-%d (%d articles)",
            len(all_links), total_pages, start_page, end_page, len(selected),
        )
        return self._crawl_details(selected)

    def _fetch_all_links(self) -> List[str]:
        """抓取列表页一次并提取按顺序去重后的全部文章链接。"""
        logger.info(f"Fetching Sina roll list: {self.BASE_URL}")
        response = self._fetch_page(self.BASE_URL)
        response.encoding = 'utf-8'
        soup = self._parse_html(response.text)

        # 官方列表在 #listcontent 中（隐藏 ul 由 rollnews2025.js 切片渲染）；
        # 找不到时回退到全页链接扫描，保持对旧版页面的兼容。
        container = soup.find(id='listcontent') or soup

        news_links: List[str] = []
        seen = set()
        for link in container.find_all('a', href=True):
            href = (link.get('href') or '').strip().split('#')[0]
            if href.startswith('//'):
                href = 'http:' + href
            elif href.startswith('/'):
                href = 'https://finance.sina.com.cn' + href
            if 'finance.sina.com.cn' not in href:
                continue
            if '/stock/' not in href and '/roll/' not in href:
                continue
            if href in seen:
                continue
            seen.add(href)
            news_links.append(href)

        logger.info(f"Found {len(news_links)} unique news links on Sina roll list")
        return news_links

    def _crawl_details(self, news_urls: List[str]) -> List[NewsItem]:
        """按给定顺序抓取文章详情页，单篇失败不影响其余文章。"""
        news_list: List[NewsItem] = []
        for idx, news_url in enumerate(news_urls, 1):
            try:
                logger.debug(f"Crawling news {idx}/{len(news_urls)}: {news_url}")
                news_item = self._crawl_news_detail(news_url)
                if news_item:
                    news_list.append(news_item)
                    logger.debug(f"Successfully crawled: {news_item.title[:50]}")
            except Exception as e:
                logger.warning(f"Failed to crawl news detail {news_url}: {e}")
                continue
        return news_list

    def _crawl_page(self, page: int) -> List[NewsItem]:
        """
        爬取单页新闻列表（兼容入口，等价于 crawl(page, page)）

        Args:
            page: 页码（从 1 开始，每页 40 条）

        Returns:
            新闻列表
        """
        page = max(1, page)
        all_links = self._fetch_all_links()
        selected = all_links[(page - 1) * self.PAGE_SIZE : page * self.PAGE_SIZE]
        news_list = self._crawl_details(selected)
        logger.info(f"Successfully crawled {len(news_list)} news items from page {page}")
        return news_list
    
    def _crawl_news_detail(self, url: str) -> Optional[NewsItem]:
        """
        爬取新闻详情页
        
        Args:
            url: 新闻URL
            
        Returns:
            新闻项或None
        """
        try:
            response = self._fetch_page(url)
            response.encoding = BeautifulSoup(response.content, "lxml").original_encoding
            raw_html = response.text  # 保存原始 HTML
            soup = self._parse_html(raw_html)
            
            # 提取标题
            title = self._extract_title(soup)
            if not title:
                return None
            
            # 提取摘要和关键词
            summary, keywords = self._extract_meta(soup)
            
            # 提取发布时间
            publish_time = self._extract_date(soup)
            
            # 提取关联股票代码
            stock_codes = self._extract_stock_codes(soup)
            
            # 提取正文
            content = self._extract_content(soup)
            if not content or len(content) < 50:
                return None
            
            return NewsItem(
                title=title,
                content=content,
                url=url,
                source=self.SOURCE_NAME,
                publish_time=publish_time,
                summary=summary,
                keywords=keywords,
                stock_codes=stock_codes,
                raw_html=raw_html,  # 保存原始 HTML
            )
            
        except Exception as e:
            logger.error(f"Error crawling {url}: {e}")
            return None
    
    def _extract_title(self, soup: BeautifulSoup) -> Optional[str]:
        """提取标题"""
        # 尝试多个可能的标题位置
        title_tag = soup.find('h1', class_='main-title')
        if not title_tag:
            title_tag = soup.find('h1')
        if not title_tag:
            title_tag = soup.find('title')
        
        if title_tag:
            title = title_tag.get_text().strip()
            # 移除来源信息
            title = re.sub(r'[-_].*?(新浪|财经|网)', '', title)
            return title.strip()
        return None
    
    def _extract_meta(self, soup: BeautifulSoup) -> tuple:
        """提取元数据（摘要和关键词）"""
        summary = ""
        keywords = []
        
        for meta in soup.find_all('meta'):
            name = meta.get('name', '').lower()
            content = meta.get('content', '')
            
            if name == 'description':
                summary = content
            elif name == 'keywords':
                keywords = [kw.strip() for kw in content.split(',') if kw.strip()]
        
        return summary, keywords
    
    def _extract_date(self, soup: BeautifulSoup) -> Optional[datetime]:
        """提取发布时间"""
        # 查找时间标签
        for span in soup.find_all('span'):
            # 检查 class 属性
            class_attr = span.get('class', [])
            if 'date' in class_attr or 'time-source' in class_attr:
                date_text = span.get_text()
                return self._parse_date(date_text)
            
            # 检查 id 属性
            if span.get('id') == 'pub_date':
                date_text = span.get_text()
                return self._parse_date(date_text)
        
        return None
    
    def _parse_date(self, date_text: str) -> Optional[datetime]:
        """解析日期字符串"""
        try:
            # 格式：2024年12月01日 10:30
            date_text = date_text.strip()
            date_text = date_text.replace('年', '-').replace('月', '-').replace('日', '')
            
            # 尝试多种格式
            for fmt in [
                '%Y-%m-%d %H:%M',
                '%Y-%m-%d %H:%M:%S',
                '%Y-%m-%d',
            ]:
                try:
                    return datetime.strptime(date_text.strip(), fmt)
                except ValueError:
                    continue
        except Exception:
            pass
        
        return None
    
    def _extract_stock_codes(self, soup: BeautifulSoup) -> List[str]:
        """提取关联股票代码"""
        stock_codes = []
        
        for span in soup.find_all('span'):
            span_id = span.get('id', '')
            if span_id.startswith('stock_'):
                # 格式：stock_sh600519
                code = span_id[6:]  # 移除 'stock_' 前缀
                if code:
                    stock_codes.append(code.upper())
        
        return list(set(stock_codes))
    
    def _extract_content(self, soup: BeautifulSoup) -> str:
        """提取正文内容"""
        # 尝试使用更精确的选择器
        content_selectors = [
            {'id': 'artibody'},
            {'class': 'article-content'},
            {'class': 'article'},
            {'id': 'article'},
        ]
        
        for selector in content_selectors:
            content_div = soup.find(['div', 'article'], selector)
            if content_div:
                # 1. 移除明确的噪音元素
                for tag in content_div.find_all(['script', 'style', 'iframe', 'ins', 'select', 'input', 'button', 'form']):
                    tag.decompose()
                
                # 2. 移除特定的广告和推荐块
                for ad in content_div.find_all(class_=re.compile(r'ad|banner|share|otherContent|recommend|app-guide', re.I)):
                    ad.decompose()

                # 3. 获取所有文本，使用换行符分隔
                # 关键修改：使用 get_text 而不是 find_all('p')，确保不漏掉裸露的文本节点
                full_text = content_div.get_text(separator='\n', strip=True)
                
                # 4. 按行分割并清洗
                lines = full_text.split('\n')
                article_parts = []
                
                for line in lines:
                    line = line.strip()
                    if not line:
                        continue
                        
                    # 5. 过滤和清洗行
                    # 检查中文比例
                    chinese_ratio = self._extract_chinese_ratio(line)
                    
                    # 宽松的保留策略：
                    # - 忽略极短的非中文行（可能是页码、特殊符号）
                    if len(line) < 2:
                        continue
                        
                    # 保留条件：
                    # 1. 包含一定比例中文（>5%）
                    # 2. 或者长文本（>20字符），可能是纯数据或英文段落
                    if chinese_ratio > 0.05 or len(line) > 20:
                        clean_line = self._clean_text(line)
                        if clean_line and not self._is_noise_text(clean_line):
                            article_parts.append(clean_line)
                
                if article_parts:
                    return '\n'.join(article_parts)
        
        # 后备方案：使用基类的智能提取方法
        return self._extract_article_content(soup)
    
    def _is_noise_text(self, text: str) -> bool:
        """判断是否为噪音文本（广告、版权等）"""
        noise_patterns = [
            r'^责任编辑',
            r'^编辑[:：]',
            r'^来源[:：]',
            r'^声明[:：]',
            r'^免责声明',
            r'^版权',
            r'^copyright',
            r'^点击进入',
            r'^相关阅读',
            r'^延伸阅读',
            r'^\s*$',
            r'登录新浪财经APP',
            r'搜索【信披】',
            r'缩小字体',
            r'放大字体',
            r'收藏',
            r'微博',
            r'微信',
            r'分享',
            r'腾讯QQ',
        ]
        text_lower = text.lower().strip()
        for pattern in noise_patterns:
            if re.match(pattern, text_lower, re.I) or re.search(pattern, text_lower, re.I):
                return True
        return False


# 便捷创建函数
def create_sina_crawler() -> SinaCrawlerTool:
    """创建新浪财经爬虫实例"""
    return SinaCrawlerTool()

