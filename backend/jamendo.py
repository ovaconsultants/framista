"""Jamendo discovery only. Provider streams are never returned to the mixer."""
import json
import os
import re
from configparser import ConfigParser, Error as ConfigError
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, build_opener

from fastapi import APIRouter, HTTPException, Query, Response

router = APIRouter(prefix="/api/jamendo")
CONFIG_FILE = Path(__file__).with_name("config.ini")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def client_id():
    if "JAMENDO_CLIENT_ID" in os.environ:
        return os.environ["JAMENDO_CLIENT_ID"].strip()
    config = ConfigParser(interpolation=None)
    try:
        config.read(CONFIG_FILE, encoding="utf-8-sig")
        return config.get("jamendo", "client_id", fallback="").strip()
    except (ConfigError, UnicodeError):
        return ""


@router.get("/status")
def status():
    return {"configured": bool(client_id())}


def metadata(row):
    track_id = str(row["id"])
    if not re.fullmatch(r"[0-9]{1,16}", track_id):
        raise ValueError
    license_url = str(row.get("license_ccurl", ""))
    match = re.fullmatch(
        r"https?://creativecommons\.org/(licenses/by(?:-nc)?(?:-nd|-sa)?/[1-4]\.0|publicdomain/zero/1\.0)/?",
        license_url,
    )
    return {
        "id": track_id,
        "title": str(row["name"])[:250],
        "artist": str(row["artist_name"])[:250],
        "duration": max(0, int(row["duration"])),
        "page": f"https://www.jamendo.com/track/{track_id}",
        "license": f"https://creativecommons.org/{match[1]}/" if match else None,
    }


@router.get("/search")
def search(response: Response, q: str = Query(min_length=1, max_length=120)):
    response.headers["Cache-Control"] = "no-store"
    if not q.strip():
        raise HTTPException(422, "Enter a search term.")
    if not client_id():
        raise HTTPException(503, "Jamendo search is not configured.")
    params = urlencode({"client_id": client_id(), "search": q.strip(), "format": "json",
                        "limit": 20, "type": "single albumtrack", "order": "relevance"})
    try:
        with build_opener(NoRedirect()).open(
            "https://api.jamendo.com/v3.0/tracks/?" + params, timeout=8
        ) as upstream:
            data = json.loads(upstream.read(1024 * 1024))
        if data["headers"]["status"] != "success" or not isinstance(data["results"], list):
            raise ValueError
        return [metadata(row) for row in data["results"][:20]]
    except (OSError, ValueError, KeyError, TypeError, OverflowError):
        raise HTTPException(502, "Jamendo search failed. Check the client ID or try again later.") from None
