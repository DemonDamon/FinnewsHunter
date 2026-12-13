# 修复：K 线静默返回 mock 数据（东财历史接口不可达）

Planned-with: Muse Ember 1.1
Suggested-Impl-Model: Muse Ember 1.1
Author: Damon Li
Plan-Id: 2026-12-13-finnews-kline-real-data
Parent-Plan: .cursor/plans/2026-12-13-finnews-meta-agent-capabilities.plan.md
Status: Verified 2026-12-13（日线腾讯三档与真值对齐、茅台 1542 抽查一致、分钟线新浪源数值对齐；mock 兜底断供）

## 症状与根因（2026-12-13 用户实测：彩讯股份 SZ300634 显示 ¥38.35，APP 约 ¥19）

地面真值：新浪/东方财富报价均显示 SZ300634 于 2026-12-11 收盘 19.01（前收 19.51），用户 APP「十几块」正确。后端 `GET /stocks/SZ300634/kline?adjust=` 三档返回 ~42–51 的随机走势 —— 因为 akshare 的东财历史接口 `push2his.eastmoney.com` 在本机代理下连接失败（`ProxyError: Unable to connect to proxy`，日志 22:47 三档各一条），`stock_data_service.get_kline_data` 捕获异常后返回 `_generate_mock_kline` 的随机游走假数据（未知代码基准价 50.0；茅台因硬编码基准 1500 偶然「看似正确」掩盖问题），前端却标注「数据来源：akshare · 真实行情」。`adjust` 参数透传本身无误（差异仅是三条独立随机序列）。

实测可达源（经本机代理）：
- 腾讯 `web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sz300634,day,{start},{end},{count},{adjust}`：支持 qfq/hfq/不复权，与新浪逐项一致（12-11 open 19.000 close 19.010 high 19.440 low 18.810 vol 101806 手）；行格式 `[date, open, close, high, low, volume(手)]`，key 分别为 `day`/`qfqday`/`hfqday`。
- 新浪 `money.finance.sina.com.cn/.../CN_MarketData.getKLineData?scale=240`：仅不复权，作交叉校验不入代码。
- 东财 `push2his`（直连与代理均失败）、`push2` K线（HTTP 000）不可用。

## 修复设计（`backend/app/services/stock_data_service.py`）

1. **日线主源改腾讯、东财备用**：`_fetch_daily_kline` 先走新 `_fetch_tencent_daily(symbol, limit, adjust)`，失败/空再走现有 akshare 路径（改名为 `_fetch_daily_kline_akshare` 保留），两者皆空返回 `[]`。
   - 纯函数解析器 `_parse_tencent_daily(payload: dict, tencent_symbol: str, adjust: str) -> list[dict]`（模块级或静态方法，便于单测免网络）：按 adjust 取 `day|qfqday|hfqday`，行序 `[date, open, close, high, low, volume]` 映射为既有字段；`turnover=0.0`、`turnover_rate=0.0`，`change_percent/change_amount/amplitude` 由序列内前收计算（首行 0）。
   - 请求：`param={tsym},day,{start:%Y-%m-%d},{end:%Y-%m-%d},{count},{adjust}`，`count=min(max(limit*2, limit), 640)`，start 按既有窗口 `now - limit*1.6 天`；`requests.get(url, timeout=15)`（同步请求经 `loop.run_in_executor` 调用，与 akshare 既有执行方式一致）；响应 `code != 0` 或无 key 视为失败。
   - `tsym` 映射 `_tencent_symbol(code6) -> str`：以 92/4/8 开头（北交所）→ `bj{code}`；以 6/9 开头 → `sh{code}`；其余 → `sz{code}`。
2. **分钟线改腾讯 mkline**：新 `_fetch_tencent_minute(symbol, period, limit)`，endpoint `https://web.ifzq.gtimg.cn/appstock/app/kline/mkline?param={tsym},m{period},,{count}`（count=min(limit*2,640) 不超过源上限则源返回多少用多少），响应 `data[tsym]["m{period}"]` 行 `[time(YYYYMMDDHHMM), open, close, high, low, volume]`；time 解析 `%Y%m%d%H%M`，输出 `date` 为 `%Y-%m-%d %H:%M:%S` 与现格式一致，`turnover/change_*/amplitude/turnover_rate` 沿用现分钟路径的 0。失败回退现有 akshare 分钟路径，再失败返回 `[]`。
3. **删除 K 线路径的 mock 兜底**：`get_kline_data` 中三处 `return self._generate_mock_kline(...)`（AKSHARE 不可用、空数据、异常）全部改为 `return []`（异常路径保留 error 日志；NaT 特例分支保持返回 []）。`_generate_mock_kline` 方法本身保留不删（其他潜在调用方不在本次范围），但 K 线路径不得再调用。
4. **前端来源文案**：`frontend/src/pages/StockAnalysisPage.tsx:1491` 的 `：akshare ·` 改为 `：腾讯财经 ·`（仅此一处字符串）。

## AC

后端（新增 `backend/tests/test_kline_tencent.py`，零网络）：
1. `_parse_tencent_daily`：qfq/hfq/不复权三 key 映射正确；行字段顺序 `[date,open,close,high,low,vol]` 映射正确；涨跌幅由前收计算正确（首行 0）；空 payload 返回 []。
2. `_tencent_symbol`：600519→sh600519、300634→sz300634、920819→bj920819。
3. mock 兜底已断：monkeypatch 腾讯与 akshare 两路 fetch 均抛错/返回空时 `get_kline_data` 返回 `[]`（断言不含 `_generate_mock_kline` 产物，monkeypatch 该方法为哨兵断言零调用）。
4. 分钟解析纯函数（如拆 `_parse_tencent_minute`）行映射与时间格式正确。
5. `py_compile` 通过；既有 meta 三套件不回归（`tests/test_meta_agent_actions_tolerant.py + test_meta_agent_tools.py + test_meta_agent_write_tools.py`）。

前端：
6. `npx tsc --noEmit` 错误总数维持 51 基线不新增；`npx vite build` 成功。

实机（主智能体）：重启后端后 curl 三档对比新浪/东财真值（raw 最新收盘须为 19.01，qfq 最新收盘与 raw 一致、历史值与腾讯 qfqday 一致）；茅台抽查最新收盘落在 1500 附近且与东财报价一致；60 分钟线有数据；浏览器个股页截图与 APP 19.01 对上。

## In / Out of scope

In：`stock_data_service.py` K 线两路数据源与 mock 断供、`StockAnalysisPage.tsx` 一处文案、新测试、本计划。
Out：realtime quote / get_financial_indicators / get_fund_flow 的 mock 兜底（同类问题另行登记）、东财代理配置、前端 K 线组件逻辑、akshare 依赖增删。

## 验收追加（2026-12-13 主智能体真机验收）：分钟线改新浪源

日线验收通过：SZ300634 三档最新收盘 qfq/raw=19.01、hfq=19.92，n=90 真实交易日，涨跌幅 -2.56% 与东财一致；SH600519 qfq 最新 1542.0 与东财报价一致；mock 调用点清零。

分钟线未通：腾讯 mkline 在 `web.ifzq.gtimg.cn` 返回 301 到 `web3.ifzq.gtimg.cn`，经本机代理 SSL EOF（curl -L 为 000），akshare 分钟走 push2his 同样失败 → 按「不 mock」返回 []（诚实但分钟图空白）。改走新浪分钟源（实测可达、数值对齐）：
- Endpoint：`https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={sz/sh/bj}{code}&scale={5|15|30|60}&ma=no&datalen={count}`，Header 带 `Referer: https://finance.sina.com.cn`；
- 响应行：`{"day":"2026-12-11 15:00:00","open":"19.030","high":"19.170","low":"18.940","close":"19.010","volume":"1822845"}`，volume 为「股」须 /100 转「手」与全站口径一致（akshare 成交量即手）；
- 新增纯解析 `_parse_sina_minute(rows, limit)` 与 fetch `_fetch_sina_minute(symbol, period, limit, loop)`（同步 requests + run_in_executor、timeout=15、失败返回 []）；`_fetch_minute_kline` 择路改为 新浪优先 → akshare 备用 → []；删除（或保留但不再调用）腾讯分钟 fetch/parse，Tencent 每日线不受影响；
- 1m 周期：先试新浪 scale=1，失败即返回 []（不编造）；其余字段（turnover/change/amplitude/turnover_rate=0、`date` 格式 `YYYY-MM-DD HH:MM:SS`）沿用现分钟路径；
- AC：`tests/test_kline_tencent.py` 增新浪分钟 parser 用例（行映射、volume/100、尾部 limit 截取）+ 双路失败返回 [] 用例改指新浪 fetch 哨兵；既有日线用例不回归。
