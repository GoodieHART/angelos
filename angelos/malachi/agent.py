#!/usr/bin/env python3
"""Malachi — Termux Node Agent.

A lightweight Python agent that runs on Termux/Android, registers with
Archangelos, polls for feed-fetch tasks, executes HTTP fetches using the
phone's residential IP, and submits results.
"""

from __future__ import annotations

import argparse
import json
import socket
import sys
import time
from typing import Any

import requests

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

ANDROID_USER_AGENT = (
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36"
)

POLL_INTERVAL_S = 30     # idle poll interval (seconds)
ERROR_BACKOFF_S = [5, 10, 20]  # per-retry backoff
LONG_SLEEP_S = 60        # after exhausting all retries

IP_SERVICES: list[tuple[str, str, str | None]] = [
    ("https://httpbin.org/ip", "json", "origin"),
    ("https://ifconfig.me", "text", None),
    ("https://api.ipify.org?format=json", "json", "ip"),
]

# ---------------------------------------------------------------------------
# IP detection
# ---------------------------------------------------------------------------


def detect_ip() -> str:
    """Detect the public IP address of this node.

    Tries several services in order of preference and returns the first
    successful result.  Returns ``"unknown"`` if every service fails.
    """
    for url, kind, field in IP_SERVICES:
        try:
            resp = requests.get(url, timeout=10)
            resp.raise_for_status()
            if kind == "json":
                data: dict[str, Any] = resp.json()
                if field:
                    return str(data[field])
            else:
                return resp.text.strip()
        except (requests.RequestException, json.JSONDecodeError, KeyError, ValueError):
            continue
    return "unknown"


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------


def register(archangelos_url: str, node_id: str, ip: str) -> bool:
    """Register this node with the Archangelos coordinator.

    Returns ``True`` on success, ``False`` on failure.
    """
    url = f"{archangelos_url.rstrip('/')}/angelos/register"
    payload: dict[str, Any] = {
        "node_id": node_id,
        "ip": ip,
        "capabilities": ["simple_http"],
    }
    try:
        resp = requests.post(url, json=payload, timeout=10)
        resp.raise_for_status()
        print(f"[MALACHI] Registered as {node_id} — IP: {ip}")
        return True
    except requests.RequestException as exc:
        print(f"[MALACHI] Registration failed: {exc}", file=sys.stderr)
        return False


# ---------------------------------------------------------------------------
# Task polling
# ---------------------------------------------------------------------------


def poll_task(archangelos_url: str, node_id: str) -> dict[str, Any] | None:
    """Poll Archangelos for a pending task.

    Returns the task dict if a task is available, or ``None`` when idle.
    Raises ``requests.RequestException`` on connection errors so the caller
    can implement retry logic.
    """
    url = f"{archangelos_url.rstrip('/')}/angelos/task"
    params = {"node_id": node_id}
    resp = requests.get(url, params=params, timeout=10)
    resp.raise_for_status()
    data: dict[str, Any] = resp.json()
    if data.get("task_id") is None:
        return None
    return data


# ---------------------------------------------------------------------------
# Task execution
# ---------------------------------------------------------------------------


def execute_task(task: dict[str, Any]) -> dict[str, Any]:
    """Execute a feed-fetch task by HTTP GET.

    Returns a result dict suitable for submission to Archangelos.
    """
    task_url: str = task["url"]
    task_id: str = task["task_id"]
    start = time.monotonic()
    try:
        resp = requests.get(
            task_url,
            headers={"User-Agent": ANDROID_USER_AGENT},
            timeout=30,
        )
        elapsed_ms = int((time.monotonic() - start) * 1000)
        return {
            "task_id": task_id,
            "raw_data": resp.text,
            "status_code": resp.status_code,
            "fetch_time_ms": elapsed_ms,
        }
    except requests.RequestException as exc:
        elapsed_ms = int((time.monotonic() - start) * 1000)
        return {
            "task_id": task_id,
            "raw_data": "",
            "status_code": 0,
            "fetch_time_ms": elapsed_ms,
            "error": str(exc),
        }


# ---------------------------------------------------------------------------
# Result submission
# ---------------------------------------------------------------------------


def submit_result(archangelos_url: str, result: dict[str, Any]) -> None:
    """Submit a fetch result back to Archangelos.

    Raises ``requests.RequestException`` on connection / HTTP errors so the
    caller can implement retry logic.
    """
    url = f"{archangelos_url.rstrip('/')}/angelos/result"
    resp = requests.post(url, json=result, timeout=10)
    resp.raise_for_status()


# ---------------------------------------------------------------------------
# Retry helper
# ---------------------------------------------------------------------------


def run_with_retry(backoff: list[int], long_sleep: int, fn_name: str, fn, *args, **kwargs):
    """Call *fn* with retries.

    If the call raises ``requests.RequestException`` it is retried up to
    ``len(backoff)`` times with increasing backoff.  If all retries fail the
    agent sleeps for *long_sleep* seconds before returning control.
    """
    for attempt, delay in enumerate(backoff, start=1):
        try:
            return fn(*args, **kwargs)
        except requests.RequestException as exc:
            print(
                f"[MALACHI] {fn_name} error (attempt {attempt}/{len(backoff)}): "
                f"{exc} — retrying in {delay}s",
                file=sys.stderr,
            )
            time.sleep(delay)
    # Final attempt (no retry after this)
    try:
        return fn(*args, **kwargs)
    except requests.RequestException as exc:
        print(
            f"[MALACHI] {fn_name} failed after {len(backoff)} retries: {exc} "
            f"— sleeping {long_sleep}s",
            file=sys.stderr,
        )
        time.sleep(long_sleep)
        return None


# ---------------------------------------------------------------------------
# Main loop
# ---------------------------------------------------------------------------


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Malachi — Termux Node Agent for Archangelos"
    )
    parser.add_argument(
        "--archangelos",
        required=True,
        help="URL of the Archangelos coordinator (e.g. http://192.168.1.100:3000)",
    )
    parser.add_argument(
        "--name",
        default=socket.gethostname(),
        help="Node identifier (default: hostname)",
    )
    args = parser.parse_args()

    node_id = args.name
    archangelos_url = args.archangelos

    # Detect public IP
    ip = detect_ip()

    # Register with coordinator (no retry — keep going even if it fails)
    if not register(archangelos_url, node_id, ip):
        print(
            "[MALACHI] Registration failed — will continue and retry on next poll",
            file=sys.stderr,
        )

    while True:
        # ---- Poll ----
        task = run_with_retry(
            ERROR_BACKOFF_S,
            LONG_SLEEP_S,
            "poll",
            poll_task,
            archangelos_url,
            node_id,
        )

        # If polling returned None (not a connection error), we're idle
        if task is None:
            print(f"[MALACHI] No tasks — sleeping {POLL_INTERVAL_S}s")
            time.sleep(POLL_INTERVAL_S)
            continue

        # ---- Execute ----
        result = execute_task(task)

        # ---- Submit ----
        submit_ok = run_with_retry(
            ERROR_BACKOFF_S,
            LONG_SLEEP_S,
            "submit",
            submit_result,
            archangelos_url,
            result,
        )

        if submit_ok is None:
            # retries exhausted — skip and move on
            pass
        else:
            status = result.get("status_code", 0)
            fetch_time_s = result.get("fetch_time_ms", 0) / 1000.0
            task_url = task.get("url", "?")
            print(f"[MALACHI] Fetched {task_url} — {status} in {fetch_time_s:.1f}s")

        # Brief pause before the next poll cycle
        time.sleep(1)


if __name__ == "__main__":
    main()
