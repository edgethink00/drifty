"""Read exported activity without inferring timestamps from aggregate reports."""

from __future__ import annotations

import csv
import io
import json
import math
import re
from bisect import bisect_right
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

MAX_IMPORT_BYTES = 32 * 1024 * 1024
MAX_IMPORT_ROWS = 250_000
PROVIDERS = frozenset({"rize", "activitywatch", "timing", "manictime", "rescuetime", "drifty"})


class ImportErrorCode(ValueError):
    """Error codes deliberately contain no file text."""


@dataclass(frozen=True)
class ImportedRecord:
    start: int
    end: int
    app: str
    title: str = ""
    bundle: str = ""
    domain: str = ""
    recorded_seconds: int | None = None
    # A Drifty category and focus level from the source file, or empty.
    category: str = ""
    productivity: str = ""


@dataclass(frozen=True)
class UsageTotal:
    timestamp: int
    app: str
    seconds: int


@dataclass(frozen=True)
class ParsedImport:
    records: list[ImportedRecord]
    totals: list[UsageTotal]
    invalid: int = 0
    # True when some times had no offset and were read in the given time zone.
    zone_assumed: bool = False


def _text(value: object, limit: int = 500) -> str:
    if not isinstance(value, str):
        return ""
    return value.encode("utf-8", errors="replace").decode("utf-8").replace("\x00", "").strip()[:limit]


def _domain(value: object) -> str:
    url = _text(value, 8192)
    if not url:
        return ""
    try:
        parts = urlsplit(url if "://" in url else "//" + url)
        host = parts.hostname
        if parts.scheme not in {"", "http", "https"} or not host or "." not in host or any(c.isspace() for c in host):
            return ""
        return host.rstrip(".").encode("idna").decode("ascii").lower()
    except (ValueError, UnicodeError):
        return ""


def _stamp(value: object, zone: ZoneInfo | None, *, month_first: bool = False, naive: list[bool] | None = None) -> int:
    text = _text(value, 100)
    # CSVs can put a space before UTC offsets. Python 3.9 also requires the colon.
    text = re.sub(r"\s*([+-]\d{2}):?(\d{2})$", r"\1:\2", text).replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        formats = ("%m/%d/%Y %H:%M:%S", "%m/%d/%Y %I:%M:%S %p", "%m/%d/%Y %H:%M", "%m/%d/%Y %I:%M %p")
        dt = None
        if month_first:
            for pattern in formats:
                try:
                    dt = datetime.strptime(text, pattern)
                    break
                except ValueError:
                    continue
        if dt is None:
            raise ValueError("invalid timestamp") from None
    if dt.tzinfo is None:
        if zone is None:
            raise ImportErrorCode("timezone_required")
        if naive is not None:
            naive.append(True)
        candidates = set()
        for fold in (0, 1):
            aware = dt.replace(tzinfo=zone, fold=fold)
            utc = aware.astimezone(timezone.utc)
            if utc.astimezone(zone).replace(tzinfo=None) == dt:
                candidates.add(utc)
        if len(candidates) != 1:
            raise ValueError("ambiguous or nonexistent local timestamp")
        dt = candidates.pop()
    return round(dt.timestamp())


def _key(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.casefold())


def _csv(data: str) -> list[list[str]]:
    # These sources use comma or the regional semicolon delimiter. The
    # headerless portable RescueTime CSV can contain quoted commas in field data.
    first_line = data.partition("\n")[0]
    try:
        delimiter = csv.Sniffer().sniff(first_line, delimiters=",;\t").delimiter
    except csv.Error:
        delimiter = ","
    return [row for row in csv.reader(io.StringIO(data, newline=""), delimiter=delimiter, strict=True)
            if any(cell.strip() for cell in row)]


def _pick(data: dict, *keys: str) -> object:
    return next((data[key] for key in keys if data.get(key) not in (None, "")), "")


_START_KEYS = ("starttime", "startdate", "startedat", "start", "from", "fromtime")
_END_KEYS = ("endtime", "enddate", "endedat", "end", "stop", "to", "totime")
_APP_KEYS = ("appname", "applicationname", "application", "app", "program", "activity", "group")

DRIFTY_CATEGORIES = frozenset({
    "workspace", "learning", "communication", "music", "game",
    "social_media", "entertainment", "shopping", "utility",
})
PRODUCTIVITY_LABELS = frozenset({"focus", "neutral", "drift"})

# Another tracker's own category name, read as a Drifty category and the focus
# level Drifty gives that kind of activity. A keyword matches the start of a
# word and the first matching line wins, so the specific kinds come first.
# Drifty's app and site registry still decides the apps it knows.
_CATEGORY_KEYWORDS = (
    (("social",), "social_media", "drift"),
    (("game", "gaming"), "game", "drift"),
    (("shop",), "shopping", "drift"),
    (("entertain", "video", "stream", "movie", "news"), "entertainment", "drift"),
    (("music", "audio", "podcast"), "music", "neutral"),
    (("learn", "educat", "course", "study", "reference", "reading", "research"), "learning", "focus"),
    (("meet", "messag", "email", "mail", "chat", "communicat", "call", "calendar", "schedul"), "communication", "neutral"),
    (("code", "coding", "develop", "engineer", "design", "writ", "document", "productiv", "project",
      "plan", "work", "business", "office", "spreadsheet", "presentation", "analy", "data"), "workspace", "focus"),
    (("utilit", "system", "file", "setting", "tool", "security"), "utility", "neutral"),
)


def _classification(provider: str, row: dict) -> tuple[str, str]:
    category = _text(_pick(row, "category"), 100)
    if provider == "drifty":
        # Drifty's own export names its category and focus level exactly.
        productivity = _text(_pick(row, "productivity"), 20)
        if category in DRIFTY_CATEGORIES and productivity in PRODUCTIVITY_LABELS:
            return category, productivity
        return "", ""
    words = re.findall(r"[a-z]+", category.casefold())
    for keywords, drifty_category, productivity in _CATEGORY_KEYWORDS:
        if any(word.startswith(keyword) for word in words for keyword in keywords):
            return drifty_category, productivity
    return "", ""


def _parse_interval_rows(provider: str, rows: list[dict], zone: ZoneInfo | None) -> ParsedImport:
    records = []
    invalid = 0
    naive: list[bool] = []
    now = int(datetime.now(timezone.utc).timestamp())
    for row in rows:
        try:
            app = _text(_pick(row, *_APP_KEYS), 250)
            if not app:
                raise ValueError("missing app")
            start_text, end_text = _pick(row, *_START_KEYS), _pick(row, *_END_KEYS)
            # A date-only result is a report bucket, not an observed activity.
            if not all(re.search(r"\d:\d{2}", _text(value, 100)) for value in (start_text, end_text)):
                raise ValueError("missing time")
            start = _stamp(start_text, zone, month_first=True, naive=naive)
            end = _stamp(end_text, zone, month_first=True, naive=naive)
            recorded = None
            if provider == "drifty":
                # The measured time can differ from the wall-clock span. Use
                # Drifty's effective bounds and preserve the measured seconds.
                recorded = round(float(_pick(row, "durationseconds")))
                if end < start or recorded <= 0:
                    raise ValueError("invalid duration")
                end = max(end, start + recorded)
            if not start < end <= now:
                raise ValueError("invalid interval")
            category, productivity = _classification(provider, row)
            records.append(ImportedRecord(
                start, end, app,
                _text(_pick(row, "windowtitle", "title", "pagetitle", "document")),
                _text(_pick(row, "bundleid", "applicationid"), 250),
                _domain(_pick(row, "url", "siteurl", "site", "domain")),
                recorded,
                category,
                productivity,
            ))
        except ImportErrorCode:
            raise
        except (ValueError, TypeError, OverflowError):
            invalid += 1
    return ParsedImport(records, [], invalid, bool(naive))


def _interval_rows(provider: str, data: str) -> list[dict]:
    if data.lstrip().startswith(("{", "[")):
        document = json.loads(data)
        if provider == "drifty":
            rows = document.get("records") if isinstance(document, dict) and document.get("app") == "Drifty" else None
        elif provider == "timing":
            rows = document if isinstance(document, list) else document.get("activities")
        else:
            rows = None
        if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
            raise ImportErrorCode("wrong_format")
        normalized = [{_key(key): value for key, value in row.items()} for row in rows]
        headers = set().union(*(row.keys() for row in normalized)) if normalized else set()
    else:
        rows = _csv(data)
        if not rows:
            raise ImportErrorCode("empty_file")
        headers = [_key(cell) for cell in rows[0]]
        normalized = [dict(zip(headers, row)) for row in rows[1:]]
        headers = set(headers)
    if provider == "rize":
        matches = {"starttime", "endtime", "appname", "bundleid"} <= headers
    elif provider == "drifty":
        matches = {"startedat", "endedat", "durationseconds", "app"} <= headers
    else:
        matches = (
            bool(headers.intersection(_APP_KEYS))
            and bool(headers.intersection(_START_KEYS))
            and bool(headers.intersection(_END_KEYS))
        )
    if not matches:
        raise ImportErrorCode("wrong_format")
    return normalized


def _watcher_kind(bucket_id: str, bucket: dict) -> str:
    kind = bucket.get("type")
    if kind in {"currentwindow", "afkstatus", "web.tab.current"}:
        return kind
    for prefix, kind in (("aw-watcher-window_", "currentwindow"), ("aw-watcher-afk_", "afkstatus"),
                         ("aw-watcher-web-", "web.tab.current")):
        if bucket_id.startswith(prefix):
            return kind
    return ""


def _intervals(items: list[tuple[int, int]]) -> list[tuple[int, int]]:
    merged: list[tuple[int, int]] = []
    for start, end in sorted(items):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    return merged


def _overlaps(intervals: list, ends: list[int], start: int, end: int):
    for index in range(bisect_right(ends, start), len(intervals)):
        interval = intervals[index]
        if interval[0] >= end:
            break
        yield interval


def _browser(app: str) -> str:
    if app.casefold() in {"chrome.exe", "google chrome", "google chrome.app", "chrome"}:
        return "chrome"
    if app.casefold() in {"firefox.exe", "firefox", "firefox.app", "mozilla firefox"}:
        return "firefox"
    if app.casefold() in {"msedge.exe", "microsoft edge", "microsoft edge.app", "edge"}:
        return "edge"
    return ""


def _activitywatch(data: str) -> ParsedImport:
    document = json.loads(data)
    if not isinstance(document, dict):
        raise ImportErrorCode("wrong_format")
    buckets = document.get("buckets")
    if buckets is None and isinstance(document.get("id"), str) and "events" in document:
        buckets = {document["id"]: document}
    if not isinstance(buckets, dict):
        raise ImportErrorCode("wrong_format")
    windows: list[tuple[str, ImportedRecord]] = []
    active: dict[str, list[tuple[int, int]]] = {}
    web: dict[tuple[str, str], list[tuple[int, int, str, str, bool]]] = {}
    invalid = 0
    events_seen = 0
    for bucket_id, bucket in buckets.items():
        if not isinstance(bucket, dict):
            continue
        kind = _watcher_kind(bucket_id, bucket)
        events = bucket.get("events")
        if not kind or not isinstance(events, list):
            continue
        events_seen += len(events)
        if events_seen > MAX_IMPORT_ROWS:
            raise ImportErrorCode("too_large")
        host = _text(bucket.get("hostname")) or bucket_id.partition("_")[2]
        if kind == "afkstatus":
            active.setdefault(host, [])
        for event in events:
            try:
                fields = event["data"]
                if not isinstance(fields, dict):
                    raise ValueError("invalid data")
                start = _stamp(event["timestamp"], None)
                duration = float(event["duration"])
                if not math.isfinite(duration):
                    raise ValueError("invalid duration")
                end = round(datetime.fromisoformat(event["timestamp"].replace("Z", "+00:00")).timestamp() + duration)
                if end <= start or end > datetime.now(timezone.utc).timestamp():
                    continue
                if kind == "afkstatus" and fields.get("status") == "not-afk":
                    active[host].append((start, end))
                elif kind == "currentwindow":
                    app = _text(fields.get("app"), 250)
                    if app:
                        windows.append((host, ImportedRecord(start, end, app, _text(fields.get("title")))))
                elif kind == "web.tab.current":
                    browser = bucket_id.partition("aw-watcher-web-")[2].partition("_")[0]
                    domain = _domain(fields.get("url"))
                    private = fields.get("incognito") is True
                    if browser in {"chrome", "edge", "firefox"} and (private or domain):
                        web.setdefault((host, browser), []).append(
                            (start, end, "" if private else domain, "" if private else _text(fields.get("title")), private),
                        )
            except (KeyError, TypeError, ValueError, OverflowError):
                invalid += 1
    if not windows and not events_seen:
        raise ImportErrorCode("wrong_format")
    if any(host not in active for host, _record in windows):
        raise ImportErrorCode("activitywatch_missing_afk")
    active = {host: _intervals(ranges) for host, ranges in active.items()}
    active_ends = {host: [end for _start, end in ranges] for host, ranges in active.items()}
    for key, ranges in web.items():
        # Multiple browser events can claim the same period after a restart.
        # Keep the earlier observed event and trim overlap deterministically.
        non_overlapping = []
        last_end = 0
        for start, end, domain, title, private in sorted(ranges, key=lambda part: (part[0], not part[4], part[1])):
            start = max(start, last_end)
            if end > start:
                non_overlapping.append((start, end, domain, title, private))
                last_end = end
        web[key] = non_overlapping
    web_ends = {key: [item[1] for item in ranges] for key, ranges in web.items()}
    records = []
    for host, record in windows:
        key = (host, _browser(record.app))
        for start, end in _overlaps(active[host], active_ends[host], record.start, record.end):
            start, end = max(start, record.start), min(end, record.end)
            cursor = start
            for web_start, web_end, domain, title, private in _overlaps(web.get(key, []), web_ends.get(key, []), start, end):
                web_start, web_end = max(start, web_start), min(end, web_end)
                if cursor < web_start:
                    records.append(replace(record, start=cursor, end=web_start))
                if not private:
                    records.append(replace(record, start=web_start, end=web_end, domain=domain, title=title or record.title))
                cursor = web_end
            if cursor < end:
                records.append(replace(record, start=cursor, end=end))
            if len(records) > MAX_IMPORT_ROWS:
                raise ImportErrorCode("too_large")
    return ParsedImport(records, [], invalid)


def _rescuetime(data: str, zone: ZoneInfo | None) -> ParsedImport:
    rows = _csv(data)
    if not rows:
        raise ImportErrorCode("empty_file")
    if len(rows) > MAX_IMPORT_ROWS:
        raise ImportErrorCode("too_large")
    headers = [_key(cell) for cell in rows[0]]
    date_key = next((key for key in ("date", "datetime", "timestamp") if key in headers), None)
    duration_key = next((key for key in ("timespentinseconds", "timespentseconds", "durationseconds", "seconds") if key in headers), None)
    if date_key and duration_key and "activity" in headers:
        indices = (headers.index(date_key), headers.index("activity"), headers.index(duration_key))
        rows = rows[1:]
    elif len(rows[0]) == 6 and re.match(r"^\d{4}-\d\d-\d\d[ T]", rows[0][0]):
        # Portable User History has no header and reports hours with app
        # totals. Its values are never interpreted as contiguous time.
        indices = (0, 1, 5)
    else:
        raise ImportErrorCode("wrong_format")
    totals = []
    invalid = 0
    naive: list[bool] = []
    for row in rows:
        try:
            stamp, app, seconds = (row[index] for index in indices)
            timestamp = _stamp(stamp, zone, month_first=True, naive=naive)
            seconds = int(seconds)
            app = _text(app, 250)
            if not 0 < seconds <= 2**31 - 1 or not app:
                raise ValueError("invalid total")
            totals.append(UsageTotal(timestamp, app, seconds))
        except ImportErrorCode:
            raise
        except (IndexError, ValueError, OverflowError):
            invalid += 1
    return ParsedImport([], totals, invalid, bool(naive))


def parse_activity_file(provider: str, data: str, timezone_name: str | None) -> ParsedImport:
    if provider not in PROVIDERS or not isinstance(data, str):
        raise ImportErrorCode("wrong_format")
    if len(data.encode("utf-8", errors="replace")) > MAX_IMPORT_BYTES:
        raise ImportErrorCode("too_large")
    data = data.removeprefix("\ufeff")
    if not data.strip():
        raise ImportErrorCode("empty_file")
    try:
        zone = ZoneInfo(timezone_name) if timezone_name else None
    except (ValueError, TypeError, ZoneInfoNotFoundError):
        raise ImportErrorCode("invalid_timezone") from None
    try:
        if provider == "activitywatch":
            return _activitywatch(data)
        if provider == "rescuetime":
            return _rescuetime(data, zone)
        rows = _interval_rows(provider, data)
        if len(rows) > MAX_IMPORT_ROWS:
            raise ImportErrorCode("too_large")
        return _parse_interval_rows(provider, rows, zone)
    except (csv.Error, json.JSONDecodeError, RecursionError):
        raise ImportErrorCode("malformed_file") from None
