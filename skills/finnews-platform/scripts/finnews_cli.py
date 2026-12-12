#!/usr/bin/env python3
"""FinnewsHunter platform CLI (standard library only).

Lets agents without MCP support call the local FinnewsHunter REST API:
stock resolution, overview/news counts, news listing, targeted-crawl
status, and the meta-agent chat (SSE passthrough).

Author: Damon Li
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_BASE_URL = "http://127.0.0.1:8000/api/v1"


def base_url() -> str:
    """Return the API base URL, honoring FINNEWS_API_BASE_URL."""
    return os.environ.get("FINNEWS_API_BASE_URL", DEFAULT_BASE_URL).rstrip("/")


def _fail(status: int, body: str) -> int:
    print(f"HTTP {status}: {body[:500]}", file=sys.stderr)
    return 1


def _request_json(path: str, *, params: dict | None = None):
    """GET *path* under the API base and return (status, payload)."""
    url = f"{base_url()}{path}"
    if params:
        url = f"{url}?{urllib.parse.urlencode(params)}"
    request = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(request) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", errors="replace")
    except (urllib.error.URLError, TimeoutError) as exc:
        print(f"Request failed: {exc}", file=sys.stderr)
        return 1, ""


def _print_json(payload) -> int:
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def _quote(code: str) -> str:
    return urllib.parse.quote(code, safe="")


def cmd_resolve(args) -> int:
    status, payload = _request_json(
        "/stocks/search/realtime", params={"q": args.keyword, "limit": 5}
    )
    if status != 200:
        return _fail(status, str(payload))
    return _print_json(payload)


def cmd_overview(args) -> int:
    status, payload = _request_json(f"/stocks/{_quote(args.code)}")
    if status != 200:
        return _fail(status, str(payload))
    return _print_json(payload)


def cmd_count(args) -> int:
    status, payload = _request_json(f"/stocks/{_quote(args.code)}")
    if status != 200:
        return _fail(status, str(payload))
    if args.days is not None and isinstance(payload, dict):
        payload = {**payload, "days": args.days}
    return _print_json(payload)


def cmd_news(args) -> int:
    status, payload = _request_json(
        f"/stocks/{_quote(args.code)}/news", params={"limit": args.limit}
    )
    if status != 200:
        return _fail(status, str(payload))
    return _print_json(payload)


def cmd_status(args) -> int:
    status, payload = _request_json(
        f"/stocks/{_quote(args.code)}/targeted-crawl/status"
    )
    if status != 200:
        return _fail(status, str(payload))
    return _print_json(payload)


def cmd_meta_chat(args) -> int:
    """POST /agents/meta-agent/chat and stream the SSE body verbatim."""
    url = f"{base_url()}/agents/meta-agent/chat"
    body = json.dumps({"message": args.message}).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={
            "Accept": "text/event-stream",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request) as response:
            for line in response:
                sys.stdout.write(line.decode("utf-8", errors="replace"))
                sys.stdout.flush()
    except urllib.error.HTTPError as exc:
        return _fail(exc.code, exc.read().decode("utf-8", errors="replace"))
    except (urllib.error.URLError, TimeoutError) as exc:
        print(f"Request failed: {exc}", file=sys.stderr)
        return 1
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="finnews_cli",
        description="FinnewsHunter platform CLI (REST fallback for agents without MCP).",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("resolve", help="Resolve a stock name/code keyword to candidates.")
    p.add_argument("keyword")
    p.set_defaults(func=cmd_resolve)

    p = sub.add_parser("overview", help="Get stock overview (GET /stocks/{code}).")
    p.add_argument("code")
    p.set_defaults(func=cmd_overview)

    p = sub.add_parser("count", help="Get stock news counts (overview total_news etc.).")
    p.add_argument("code")
    p.add_argument("--days", type=int, default=None, help="Echo a requested window in days.")
    p.set_defaults(func=cmd_count)

    p = sub.add_parser("news", help="List stock news newest first.")
    p.add_argument("code")
    p.add_argument("--limit", type=int, default=10)
    p.set_defaults(func=cmd_news)

    p = sub.add_parser("status", help="Get latest targeted-crawl status for a stock.")
    p.add_argument("code")
    p.set_defaults(func=cmd_status)

    p = sub.add_parser("meta-chat", help="Send a message to the meta-agent (prints SSE).")
    p.add_argument("message")
    p.set_defaults(func=cmd_meta_chat)

    return parser


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
