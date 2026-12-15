#!/usr/bin/env python3
"""Publish newly added website posts as Pinterest Pins.

This reads content/feed.json, skips the posts that existed at setup time, and
stores only Pinterest Pin IDs in content/pinterest-published.json. The Pin's
click-through URL always points to the matching Nook & Proper article; the
Amazon affiliate link stays on that article page.

Required environment: NP_API_KEY, PINTEREST_BOARD_ID.
Optional: NP_BASE, NP_SITE_URL, PINTEREST_MAX_PER_RUN.
"""
import argparse
import json
import os
import re
import sys
import tempfile
import urllib.error
import urllib.request
from datetime import datetime, timezone
from urllib.parse import quote

BASE = os.path.dirname(os.path.abspath(__file__))
FEED_PATH = os.path.join(BASE, "content", "feed.json")
STATE_PATH = os.path.join(BASE, "content", "pinterest-published.json")
DEFAULT_SITE = "https://nookandproper.vercel.app"
DISCLOSURE = "As an Amazon Associate I earn from qualifying purchases."


def slugify(title):
    return re.sub(r"[^a-zA-Z0-9]+", "-", str(title)).strip("-").lower()[:70].rstrip("-")


def pin_urls(post, site_url):
    slug = slugify(post.get("title", ""))
    pin = str(post.get("pin", ""))
    if not slug or not re.fullmatch(r"[A-Za-z0-9_-]+\.png", pin):
        raise ValueError("post must have a title and a safe .png pin filename")
    site_url = site_url.rstrip("/")
    return f"{site_url}/pins/{quote(pin)}", f"{site_url}/p/{quote(slug)}"


def load_feed():
    with open(FEED_PATH, encoding="utf-8") as f:
        feed = json.load(f)
    if not isinstance(feed, list):
        raise ValueError("content/feed.json must contain a JSON array")
    return feed


def load_state():
    if not os.path.exists(STATE_PATH):
        return None
    with open(STATE_PATH, encoding="utf-8") as f:
        state = json.load(f)
    state.setdefault("posted", {})
    state.setdefault("skipped_existing", {})
    return state


def save_state(state):
    os.makedirs(os.path.dirname(STATE_PATH), exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix="pinterest-published-", suffix=".json", dir=os.path.dirname(STATE_PATH))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(state, f, indent=2, ensure_ascii=False)
            f.write("\n")
        os.replace(tmp, STATE_PATH)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def description_for(post):
    copy = " ".join(str(post.get("body", "")).split())
    room = max(0, 800 - len(DISCLOSURE) - 1)
    copy = copy[:room].rsplit(" ", 1)[0] if len(copy) > room else copy
    return f"{copy} {DISCLOSURE}".strip()


def pin_request(post, board_id, site_url, api_base, api_key):
    image_url, destination = pin_urls(post, site_url)
    payload = {
        "board_id": board_id,
        "title": str(post.get("title", ""))[:100],
        "description": description_for(post),
        "link": destination,
        "image_url": image_url,
    }
    req = urllib.request.Request(
        api_base.rstrip("/") + "/api/pinterest/pin",
        data=json.dumps(payload).encode("utf-8"),
        headers={"x-api-key": api_key, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as response:
            body = response.read().decode("utf-8")
            result = json.loads(body or "{}")
            if response.status >= 300:
                raise RuntimeError(f"Pinterest proxy returned HTTP {response.status}: {body[:500]}")
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:700]
        raise RuntimeError(f"Pinterest proxy returned HTTP {e.code}: {detail}") from e
    if not result.get("id"):
        raise RuntimeError("Pinterest did not return a Pin ID: " + json.dumps(result)[:500])
    return result, destination


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--n", type=int, default=int(os.environ.get("PINTEREST_MAX_PER_RUN", "3")))
    parser.add_argument("--dry-run", action="store_true", help="show candidates without posting or changing state")
    args = parser.parse_args()
    if args.n < 1:
        parser.error("--n must be at least 1")

    feed = load_feed()
    state = load_state()
    if state is None:
        # Safe first-run behavior: never blast historical site content onto Pinterest.
        state = {
            "version": 1,
            "baseline_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "posted": {},
            "skipped_existing": {
                str(p.get("pin")): {"title": p.get("title", ""), "reason": "already in site feed at publisher setup"}
                for p in feed if p.get("pin")
            },
        }
        if args.dry_run:
            print(json.dumps({"mode": "dry-run", "first_run": True,
                              "would_skip_existing": len(state["skipped_existing"]),
                              "note": "First run establishes a baseline; no historical Pins are posted."}, indent=2))
            return 0
        save_state(state)
        print(json.dumps({"first_run": True, "baseline_posts": len(state["skipped_existing"]),
                          "published": 0,
                          "note": "Baseline saved. Newly added feed posts will be eligible on the next run."}, indent=2))
        return 0

    posted = state["posted"]
    skipped = state["skipped_existing"]
    candidates = [p for p in reversed(feed)
                  if p.get("pin") and p["pin"] not in posted and p["pin"] not in skipped]
    batch = candidates[:args.n]
    site_url = os.environ.get("NP_SITE_URL", DEFAULT_SITE).rstrip("/")

    if args.dry_run:
        print(json.dumps({"mode": "dry-run", "candidates": [
            {"pin": p.get("pin"), "title": p.get("title"),
             "image": pin_urls(p, site_url)[0], "destination": pin_urls(p, site_url)[1]}
            for p in batch
        ], "remaining": max(0, len(candidates) - len(batch))}, indent=2))
        return 0

    api_key = os.environ.get("NP_API_KEY", "")
    board_id = os.environ.get("PINTEREST_BOARD_ID", "")
    api_base = os.environ.get("NP_BASE", "https://nookandproper.vercel.app")
    if not api_key or not board_id:
        print("Set NP_API_KEY and PINTEREST_BOARD_ID in the publishing environment.", file=sys.stderr)
        return 2
    if not batch:
        print(json.dumps({"published": 0, "note": "No new feed posts are ready."}, indent=2))
        return 0

    successes, failures = [], []
    for post in batch:
        pin_name = str(post["pin"])
        try:
            result, destination = pin_request(post, board_id, site_url, api_base, api_key)
            record = {
                "id": result["id"],
                "title": post.get("title", ""),
                "destination": destination,
                "published_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            }
            state["posted"][pin_name] = record
            save_state(state)
            successes.append(record)
            print(f"Published {pin_name}: {result['id']}")
        except Exception as e:
            failures.append({"pin": pin_name, "error": str(e)})
            print(f"Failed {pin_name}: {e}", file=sys.stderr)

    print(json.dumps({"published": successes, "failed": failures,
                      "ready_remaining": max(0, len(candidates) - len(successes))}, indent=2))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
