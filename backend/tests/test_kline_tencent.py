"""Tests for the Tencent kline sources and the mock-fallback removal.

Zero network: parsers are pure functions fed fabricated payloads, and the
fetch-path tests monkeypatch the Tencent/akshare fetchers (plus a fake
``requests.get`` for the Tencent daily request shape).

Run with:  cd backend && python -m pytest tests/test_kline_tencent.py -q
"""

import asyncio

import pytest

from app.services import stock_data_service as svc_mod
from app.services.stock_data_service import (
    StockDataService,
    _parse_sina_minute,
    _parse_tencent_daily,
    _tencent_symbol,
)


# ---------------------------------------------------------------------------
# _tencent_symbol (AC-2)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "code,expected",
    [
        ("600519", "sh600519"),
        ("300634", "sz300634"),
        ("920819", "bj920819"),
        ("000001", "sz000001"),
        ("430047", "bj430047"),
        ("900901", "sh900901"),
        ("830799", "bj830799"),
    ],
)
def test_tencent_symbol_mapping(code, expected):
    """6/9 -> sh, 92/4/8 (BSE) -> bj, everything else -> sz."""
    assert _tencent_symbol(code) == expected


def test_tencent_symbol_accepts_prefixed_codes():
    """Prefixed inputs (SH600519 etc.) normalize to the same Tencent symbol."""
    assert _tencent_symbol("SH600519") == "sh600519"
    assert _tencent_symbol("sz300634") == "sz300634"
    assert _tencent_symbol("BJ920819") == "bj920819"


# ---------------------------------------------------------------------------
# _parse_tencent_daily (AC-1)
# ---------------------------------------------------------------------------


def _daily_payload():
    return {
        "code": 0,
        "data": {
            "sz300634": {
                "day": [
                    ["2026-12-10", "19.500", "19.510", "19.800", "19.200", "90000.000"],
                    ["2026-12-11", "19.000", "19.010", "19.440", "18.810", "101806.000"],
                ],
                "qfqday": [
                    ["2026-12-10", "18.500", "18.510", "18.800", "18.200", "90000.000"],
                    ["2026-12-11", "19.000", "19.010", "19.440", "18.810", "101806.000"],
                ],
                "hfqday": [
                    ["2026-12-10", "20.500", "20.510", "20.800", "20.200", "90000.000"],
                    ["2026-12-11", "21.000", "21.010", "21.440", "20.810", "101806.000"],
                ],
            }
        },
    }


@pytest.mark.parametrize(
    "adjust,expected_close",
    [("", 19.51), ("qfq", 18.51), ("hfq", 20.51)],
)
def test_parse_tencent_daily_adjust_key_mapping(adjust, expected_close):
    """adjust ""/qfq/hfq select the day/qfqday/hfqday response keys."""
    rows = _parse_tencent_daily(_daily_payload(), "sz300634", adjust)
    assert len(rows) == 2
    assert rows[0]["close"] == pytest.approx(expected_close)


def test_parse_tencent_daily_field_order():
    """Row order is [date, open, close, high, low, volume] (close before high/low)."""
    rows = _parse_tencent_daily(_daily_payload(), "sz300634", "")
    latest = rows[-1]
    assert latest["date"] == "2026-12-11"
    assert latest["open"] == pytest.approx(19.000)
    assert latest["close"] == pytest.approx(19.010)
    assert latest["high"] == pytest.approx(19.440)
    assert latest["low"] == pytest.approx(18.810)
    assert latest["volume"] == 101806
    assert latest["turnover"] == 0.0
    assert latest["turnover_rate"] == 0.0
    assert latest["timestamp"] > 0


def test_parse_tencent_daily_change_from_prev_close():
    """change_* / amplitude derive from the previous row's close; first row is 0."""
    payload = {
        "code": 0,
        "data": {
            "sh600519": {
                "day": [
                    ["2026-12-10", "10.000", "10.000", "10.200", "9.900", "1000.000"],
                    ["2026-12-11", "10.100", "10.500", "10.800", "10.000", "2000.000"],
                ]
            }
        },
    }
    rows = _parse_tencent_daily(payload, "sh600519", "")
    assert rows[0]["change_percent"] == 0.0
    assert rows[0]["change_amount"] == 0.0
    assert rows[0]["amplitude"] == 0.0
    assert rows[1]["change_amount"] == pytest.approx(0.5)
    assert rows[1]["change_percent"] == pytest.approx(5.0)
    assert rows[1]["amplitude"] == pytest.approx(8.0)


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"code": 1, "data": {"sz300634": {"day": [["2026-12-11", "19.0", "19.01", "19.44", "18.81", "101806.000"]]}}},
        {"code": 0, "data": {}},
        {"code": 0, "data": {"sz300634": {}}},
        {"code": 0, "data": {"sz300634": {"qfqday": []}}},
        None,
        "not-a-dict",
    ],
)
def test_parse_tencent_daily_bad_payloads_return_empty(payload):
    """Empty payload, nonzero code, or missing key all yield [] (never raise)."""
    assert _parse_tencent_daily(payload, "sz300634", "qfq") == []


def test_parse_tencent_daily_skips_short_or_bad_rows():
    """Rows with fewer than 6 columns or non-numeric prices are skipped."""
    payload = {
        "code": 0,
        "data": {
            "sz300634": {
                "day": [
                    ["2026-12-10", "19.500", "19.510"],
                    ["2026-12-11", "19.000", "19.010", "19.440", "18.810", "101806.000"],
                    ["2026-12-12", "x", "y", "z", "w", "v"],
                ]
            }
        },
    }
    rows = _parse_tencent_daily(payload, "sz300634", "")
    assert [r["date"] for r in rows] == ["2026-12-11"]


# ---------------------------------------------------------------------------
# _parse_sina_minute (acceptance addendum AC)
# ---------------------------------------------------------------------------


def _sina_minute_rows():
    return [
        {"day": "2026-12-11 14:50:00", "open": "19.000", "high": "19.020", "low": "18.990", "close": "19.005", "volume": "500000"},
        {"day": "2026-12-11 14:55:00", "open": "19.010", "high": "19.170", "low": "19.000", "close": "19.020", "volume": "600000"},
        {"day": "2026-12-11 15:00:00", "open": "19.030", "high": "19.170", "low": "18.940", "close": "19.010", "volume": "1822845"},
    ]


def test_parse_sina_minute_mapping_and_volume_conversion():
    """Sina rows map directly; volume is shares and must be converted to lots (/100)."""
    rows = _parse_sina_minute(_sina_minute_rows(), 10)
    assert len(rows) == 3
    first, latest = rows[0], rows[-1]
    assert first["date"] == "2026-12-11 14:50:00"
    assert latest["date"] == "2026-12-11 15:00:00"
    assert latest["open"] == pytest.approx(19.030)
    assert latest["close"] == pytest.approx(19.010)
    assert latest["high"] == pytest.approx(19.170)
    assert latest["low"] == pytest.approx(18.940)
    # 1,822,845 shares -> 18,228 lots (truncated after /100)
    assert latest["volume"] == 18228
    assert first["volume"] == 5000
    assert latest["turnover"] == 0
    assert latest["change_percent"] == 0
    assert latest["change_amount"] == 0
    assert latest["amplitude"] == 0
    assert latest["turnover_rate"] == 0
    assert latest["timestamp"] > 0


def test_parse_sina_minute_tail_limit():
    """Only the last ``limit`` parsed rows are kept."""
    rows = _parse_sina_minute(_sina_minute_rows(), 2)
    assert [r["date"] for r in rows] == ["2026-12-11 14:55:00", "2026-12-11 15:00:00"]


@pytest.mark.parametrize(
    "payload",
    [
        None,
        "not-a-list",
        {},
        [],
        [{"day": "bad", "open": "19.0", "high": "19.44", "low": "18.81", "close": "19.01", "volume": "100"}],
        [{"open": "19.0", "high": "19.44", "low": "18.81", "close": "19.01", "volume": "100"}],
        [{"day": "2026-12-11 15:00:00", "open": "x", "high": "19.44", "low": "18.81", "close": "19.01", "volume": "100"}],
        ["not-a-dict-row"],
    ],
)
def test_parse_sina_minute_bad_payloads_return_empty(payload):
    assert _parse_sina_minute(payload, 5) == []


def test_parse_sina_minute_skips_bad_rows_keeps_valid():
    """Malformed rows are skipped without discarding the valid ones."""
    raw = _sina_minute_rows()
    raw.insert(1, {"day": "2026-12-11 14:52:00", "open": "x", "high": "1", "low": "1", "close": "1", "volume": "1"})
    rows = _parse_sina_minute(raw, 10)
    assert [r["date"] for r in rows] == [
        "2026-12-11 14:50:00",
        "2026-12-11 14:55:00",
        "2026-12-11 15:00:00",
    ]


# ---------------------------------------------------------------------------
# Tencent daily fetch request shape (zero network via fake requests.get)
# ---------------------------------------------------------------------------


class _FakeResponse:
    def __init__(self, payload):
        self._payload = payload

    def raise_for_status(self):
        return None

    def json(self):
        return self._payload


def test_fetch_tencent_daily_request_and_tail(monkeypatch):
    """_fetch_tencent_daily builds the fqkline URL, passes timeout=15, tails to limit."""
    captured = {}

    def fake_get(url, headers=None, timeout=None):
        captured["url"] = url
        captured["timeout"] = timeout
        return _FakeResponse(_daily_payload())

    monkeypatch.setattr(svc_mod.requests, "get", fake_get)
    service = StockDataService()

    async def run():
        loop = asyncio.get_running_loop()
        return await service._fetch_tencent_daily("300634", 1, "qfq", loop)

    rows = asyncio.run(run())
    assert "param=sz300634,day," in captured["url"]
    assert ",qfq" in captured["url"]
    assert captured["timeout"] == 15
    # limit=1 keeps only the latest row (parsed from the qfqday key).
    assert [r["date"] for r in rows] == ["2026-12-11"]
    assert rows[0]["close"] == pytest.approx(19.01)


def test_fetch_tencent_daily_request_failure_returns_empty(monkeypatch):
    """A transport error inside the Tencent fetch surfaces as [], not an exception."""
    def boom(*args, **kwargs):
        raise RuntimeError("proxy down")

    monkeypatch.setattr(svc_mod.requests, "get", boom)
    service = StockDataService()

    async def run():
        loop = asyncio.get_running_loop()
        return await service._fetch_tencent_daily("300634", 5, "qfq", loop)

    assert asyncio.run(run()) == []


def test_fetch_sina_minute_request_and_tail(monkeypatch):
    """_fetch_sina_minute builds the Sina URL, sends Referer, timeout=15, tails to limit."""
    captured = {}

    def fake_get(url, headers=None, timeout=None):
        captured["url"] = url
        captured["headers"] = headers or {}
        captured["timeout"] = timeout
        return _FakeResponse(_sina_minute_rows())

    monkeypatch.setattr(svc_mod.requests, "get", fake_get)
    service = StockDataService()

    async def run():
        loop = asyncio.get_running_loop()
        return await service._fetch_sina_minute("300634", "60", 2, loop)

    rows = asyncio.run(run())
    assert "CN_MarketData.getKLineData" in captured["url"]
    assert "symbol=sz300634" in captured["url"]
    assert "scale=60" in captured["url"]
    assert "ma=no" in captured["url"]
    assert "datalen=4" in captured["url"]
    assert captured["headers"].get("Referer") == "https://finance.sina.com.cn"
    assert captured["timeout"] == 15
    assert [r["date"] for r in rows] == ["2026-12-11 14:55:00", "2026-12-11 15:00:00"]
    assert rows[-1]["volume"] == 18228


def test_fetch_sina_minute_request_failure_returns_empty(monkeypatch):
    """A transport error inside the Sina fetch surfaces as [], not an exception (incl. 1m)."""
    def boom(*args, **kwargs):
        raise RuntimeError("proxy down")

    monkeypatch.setattr(svc_mod.requests, "get", boom)
    service = StockDataService()

    async def run():
        loop = asyncio.get_running_loop()
        return await service._fetch_sina_minute("300634", "1", 5, loop)

    assert asyncio.run(run()) == []


# ---------------------------------------------------------------------------
# Mock fallback removal (AC-3)
# ---------------------------------------------------------------------------


def _install_mock_sentinel(service, calls):
    def sentinel(*args, **kwargs):
        calls["mock"] += 1
        raise AssertionError("_generate_mock_kline must not be called on the kline path")

    service._generate_mock_kline = sentinel


@pytest.mark.parametrize("akshare_mode", ["empty", "raise"])
def test_get_kline_data_daily_both_sources_fail_returns_empty_no_mock(monkeypatch, akshare_mode):
    """Tencent raising + akshare empty/raising -> get_kline_data returns [] and never mocks."""
    service = StockDataService()
    calls = {"mock": 0}
    _install_mock_sentinel(service, calls)
    monkeypatch.setattr(svc_mod, "AKSHARE_AVAILABLE", True)

    async def boom_tencent(*args, **kwargs):
        raise RuntimeError("tencent down")

    async def akshare_stub(*args, **kwargs):
        if akshare_mode == "raise":
            raise RuntimeError("push2his unreachable")
        return []

    service._fetch_tencent_daily = boom_tencent
    service._fetch_daily_kline_akshare = akshare_stub

    result = asyncio.run(service.get_kline_data("SZ300634", period="daily", limit=5, adjust="qfq"))
    assert result == []
    assert calls["mock"] == 0


def test_get_kline_data_minute_both_sources_fail_returns_empty_no_mock(monkeypatch):
    """Minute path: Sina + akshare both failing -> [] and zero mock calls."""
    service = StockDataService()
    calls = {"mock": 0}
    _install_mock_sentinel(service, calls)
    monkeypatch.setattr(svc_mod, "AKSHARE_AVAILABLE", True)

    async def boom_sina(*args, **kwargs):
        raise RuntimeError("sina down")

    async def empty_akshare(*args, **kwargs):
        return []

    service._fetch_sina_minute = boom_sina
    service._fetch_minute_kline_akshare = empty_akshare

    result = asyncio.run(service.get_kline_data("SZ300634", period="60m", limit=5))
    assert result == []
    assert calls["mock"] == 0


def test_get_kline_data_minute_prefers_sina(monkeypatch):
    """When Sina returns data, the akshare minute fallback is not consulted."""
    service = StockDataService()
    monkeypatch.setattr(svc_mod, "AKSHARE_AVAILABLE", True)
    row = {"date": "2026-12-11 15:00:00", "close": 19.01}

    async def sina_ok(*args, **kwargs):
        return [row]

    async def akshare_must_not_run(*args, **kwargs):
        raise AssertionError("akshare fallback must not run when Sina succeeds")

    service._fetch_sina_minute = sina_ok
    service._fetch_minute_kline_akshare = akshare_must_not_run

    result = asyncio.run(service.get_kline_data("SZ300634", period="60m", limit=5))
    assert result == [row]


def test_get_kline_data_daily_prefers_tencent(monkeypatch):
    """When Tencent returns data, the akshare fallback is not consulted."""
    service = StockDataService()
    monkeypatch.setattr(svc_mod, "AKSHARE_AVAILABLE", True)
    row = {"date": "2026-12-11", "close": 19.01}

    async def tencent_ok(*args, **kwargs):
        return [row]

    async def akshare_must_not_run(*args, **kwargs):
        raise AssertionError("akshare fallback must not run when Tencent succeeds")

    service._fetch_tencent_daily = tencent_ok
    service._fetch_daily_kline_akshare = akshare_must_not_run

    result = asyncio.run(service.get_kline_data("SZ300634", period="daily", limit=5, adjust=""))
    assert result == [row]
