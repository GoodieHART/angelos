#!/usr/bin/env python3
"""Hacker News RSS feed generator for Angelos Tidings.

Fetches top HN stories via Firebase API and produces RSS 2.0 XML.
Uses only stdlib — no external dependencies.

CLI:
    python3 hackernews.py                  # fetch live, print RSS
    python3 hackernews.py --input ids.json  # load IDs from file, fetch details, print RSS
"""

import argparse
import html
import json
import sys
import time
import urllib.error
import urllib.request
from email.utils import formatdate
from xml.etree import ElementTree as ET

HN_BASE = "https://hacker-news.firebaseio.com/v0"
TOP_STORIES_URL = f"{HN_BASE}/topstories.json"
STORY_URL_TPL = f"{HN_BASE}/item/{{}}.json"
USER_AGENT = "Angelos-Tidings/1.0"
REQUEST_TIMEOUT = 15


# ---------------------------------------------------------------------------
# HTTP helpers
# ---------------------------------------------------------------------------

def fetch_json(url: str) -> dict | list:
    """Fetch and parse JSON from *url* using stdlib ``urllib``."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as resp:
        return json.loads(resp.read().decode("utf-8"))


# ---------------------------------------------------------------------------
# HN API
# ---------------------------------------------------------------------------

def fetch_top_stories(n: int = 30) -> list[int]:
    """Return the top *n* story IDs from the HN Firebase API."""
    try:
        data = fetch_json(TOP_STORIES_URL)
        if not isinstance(data, list):
            return []
        return [int(sid) for sid in data[:n]]
    except (urllib.error.URLError, json.JSONDecodeError, ValueError, OSError):
        return []


def fetch_story(story_id: int) -> dict | None:
    """Fetch a single HN story dict by *story_id*, or ``None`` on failure."""
    url = STORY_URL_TPL.format(story_id)
    try:
        data = fetch_json(url)
        if isinstance(data, dict) and data.get("type") == "story" and data.get("title"):
            return data
    except (urllib.error.URLError, json.JSONDecodeError, ValueError, OSError):
        return None
    return None


# ---------------------------------------------------------------------------
# RSS builders
# ---------------------------------------------------------------------------

def story_to_rss_item(story: dict) -> ET.Element:
    """Convert a HN story dict to an RSS ``<item>`` ``Element``."""
    item = ET.Element("item")

    title_raw = str(story.get("title", ""))
    title_esc = html.escape(title_raw)
    ET.SubElement(item, "title").text = title_esc

    story_url = str(
        story.get("url")
        or f"https://news.ycombinator.com/item?id={story['id']}"
    )
    url_esc = html.escape(story_url)
    ET.SubElement(item, "link").text = url_esc

    guid = ET.SubElement(item, "guid")
    guid.set("isPermaLink", "false")
    guid.text = str(story["id"])

    pub_date = formatdate(
        timeval=float(story.get("time", time.time())),
        localtime=False,
        usegmt=True,
    )
    ET.SubElement(item, "pubDate").text = pub_date

    # Description: HTML snippet (values already HTML-escaped)
    desc_html = f"<strong>{title_esc}</strong><br/><a href=\"{url_esc}\">{url_esc}</a>"
    ET.SubElement(item, "description").text = desc_html

    return item


def generate_rss(stories: list[dict] | None = None) -> str:
    """Return a complete RSS 2.0 XML document as a string.

    If *stories* is ``None`` (default) the top 30 stories are fetched live
    from the HN Firebase API.
    """
    if stories is None:
        story_ids = fetch_top_stories(30)
        stories = [s for sid in story_ids if (s := fetch_story(sid)) is not None]

    rss = ET.Element("rss", attrib={"version": "2.0"})
    channel = ET.SubElement(rss, "channel")

    ET.SubElement(channel, "title").text = "Hacker News Top Stories"
    ET.SubElement(channel, "link").text = "https://news.ycombinator.com/"
    ET.SubElement(channel, "description").text = (
        "Top stories from Hacker News, delivered by Angelos Tidings"
    )
    ET.SubElement(channel, "language").text = "en-us"

    for story in stories:
        channel.append(story_to_rss_item(story))

    return ET.tostring(rss, encoding="unicode", xml_declaration=True)


# ---------------------------------------------------------------------------
# CLI helpers
# ---------------------------------------------------------------------------

def load_story_ids(filepath: str) -> list[int]:
    """Load a list of HN story IDs from a JSON file on disk."""
    with open(filepath, "r") as f:
        data = json.load(f)
    if isinstance(data, list):
        return [int(sid) for sid in data]
    return []


# ---------------------------------------------------------------------------
# Entry points
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate Hacker News RSS feed")
    parser.add_argument(
        "--input",
        help="JSON file with HN story IDs (fetched by phone). "
             "Omit to fetch top stories live.",
    )
    args = parser.parse_args()

    try:
        if args.input:
            story_ids = load_story_ids(args.input)
            stories: list[dict] = []
            for sid in story_ids:
                s = fetch_story(sid)
                if s is not None:
                    stories.append(s)
            rss_xml = generate_rss(stories)
        else:
            rss_xml = generate_rss()

        sys.stdout.write(rss_xml)
        sys.stdout.write("\n")
    except Exception as exc:
        sys.stderr.write(f"Error generating RSS: {exc}\n")
        sys.exit(1)
