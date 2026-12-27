# Drifty morning brief: reads this computer's recent Codex and Claude Code threads and
# prints them cut short as JSON. Sent over SSH stdin by the Drifty app; it runs with the
# standard library only, writes nothing, and returns each turn's time, the person's
# message and both ends of the agent's final answer.
# Usage: python3 - <since-epoch-seconds> [<until-epoch-seconds>]
import json
import os
import re
import sys
from datetime import datetime

try:
    from compression import zstd  # Python 3.14+
except Exception:  # older Python: compressed rollouts are skipped
    zstd = None

USER_CHARS, HEAD, TAIL, MAX_WINDOW_TURNS = 600, 250, 550, 8
MAX_FILE_BYTES = 256 * 1024 * 1024
SECRET = re.compile(r"(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|sbp_[A-Za-z0-9_]{16,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)")
INJECTED = ("<environment_context>", "# AGENTS.md instructions", "<turn_aborted>", "<user_instructions>", "<permissions instructions>")
KEYS = (b'"session_meta"', b'"UserMessage"', b'"task_complete"', b'"task_started"', b'"user_message"')


def tidy(text):
    return SECRET.sub("[redacted]", " ".join((text or "").split()))


def clip(text, limit):
    t = tidy(text)
    return t if len(t) <= limit else t[: limit - 1] + "\u2026"


def clip_ends(text, head, tail):
    t = tidy(text)
    return t if len(t) <= head + tail + 3 else t[:head] + " \u2026 " + t[-tail:]


def text_of(content):
    if isinstance(content, str):
        return content
    out = []
    for item in content or []:
        if isinstance(item, dict) and item.get("type") in ("text", "input_text", "output_text", "Text"):
            out.append(item.get("text") or "")
    return "\n".join(out)


def epoch(ts):
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
    except Exception:
        return None


def folder(cwd):
    return os.path.basename((cwd or "").rstrip("/"))


def parse_codex(data):
    meta, pending, order, turns, current = None, {}, [], [], ""
    for raw in data.splitlines():
        if not any(key in raw for key in KEYS):
            continue
        try:
            record = json.loads(raw)
        except ValueError:
            continue
        payload = record.get("payload") or {}
        ts = record.get("timestamp") or ""
        if record.get("type") == "session_meta":
            meta = meta or payload
            continue
        kind = payload.get("type")
        turn = payload.get("turn_id")
        if kind == "task_started":
            current = turn or ""
            entry = pending.setdefault(current, {"ts": "", "user": "", "trigger": None})
            entry["trigger"] = (payload.get("turn_attribution") or {}).get("turn_trigger")
            if current not in order:
                order.append(current)
        elif kind in ("item_completed", "user_message"):
            if kind == "item_completed":
                item = payload.get("item") or {}
                if item.get("type") != "UserMessage":
                    continue
                message = text_of(item.get("content"))
            else:
                message = payload.get("message") or ""
            if not message.strip() or message.lstrip().startswith(INJECTED):
                continue
            key = turn or current
            entry = pending.setdefault(key, {"ts": "", "user": "", "trigger": None})
            if not entry["user"]:
                entry["user"], entry["ts"] = message, ts
            if key not in order:
                order.append(key)
        elif kind == "task_complete":
            key = turn or current
            entry = pending.pop(key, {"ts": "", "user": "", "trigger": None})
            if key in order:
                order.remove(key)
            answer = payload.get("last_agent_message") or ""
            if entry["user"] or answer:
                turns.append(({"ts": entry["ts"] or ts, "user": clip(entry["user"], USER_CHARS),
                               "agent": clip_ends(answer, HEAD, TAIL)}, entry["trigger"]))
    for key in order:
        entry = pending.get(key)
        if entry and entry["user"]:
            turns.append(({"ts": entry["ts"], "user": clip(entry["user"], USER_CHARS), "agent": ""}, entry["trigger"]))
    if not meta:
        return None
    source = meta.get("source")
    if meta.get("originator") == "codex_exec" or source == "exec" or (isinstance(source, dict) and "subagent" in source):
        return None
    turns = [(t, trigger) for t, trigger in turns if t["ts"]]
    if not any(t["user"] and trigger in (None, "composer", "user") for t, trigger in turns):
        return None
    if not meta.get("id"):
        return None
    return {"app": "codex", "id": meta["id"], "title": "", "folder": folder(meta.get("cwd")), "host": "",
            "turns": sorted((t for t, _ in turns), key=lambda t: t["ts"])}


def parse_claude(data):
    turns, session, cwd = [], "", ""
    for raw in data.splitlines():
        try:
            record = json.loads(raw)
        except ValueError:
            continue
        session = session or record.get("sessionId") or ""
        cwd = cwd or folder(record.get("cwd"))
        if record.get("isSidechain") or record.get("isMeta") or str(record.get("entrypoint") or "").startswith("sdk"):
            continue
        message = record.get("message") or {}
        ts = record.get("timestamp") or ""
        if record.get("type") == "user" and message.get("role") == "user":
            content = message.get("content")
            if isinstance(content, list) and any(isinstance(c, dict) and c.get("type") == "tool_result" for c in content):
                continue
            words = text_of(content)
            if not words.strip() or words.lstrip().startswith(("<command-", "<local-command", "Caveat:")):
                continue
            turns.append({"ts": ts, "user": clip(words, USER_CHARS), "agent": ""})
        elif record.get("type") == "assistant" and turns:
            words = text_of(message.get("content"))
            if words.strip():
                turns[-1]["agent"] = clip_ends(words, HEAD, TAIL)
    turns = [t for t in turns if t["ts"]]
    if not turns or not session:
        return None
    return {"app": "claude", "id": session, "title": "", "folder": cwd, "host": "", "turns": turns}


def merge(a, b):
    by = {}
    for t in a + b:
        key = (t["ts"], t["user"][:80])
        old = by.get(key)
        if old is None or (not old["agent"] and t["agent"]):
            by[key] = t
    turns = sorted(by.values(), key=lambda t: t["ts"])
    out = []
    for i, t in enumerate(turns):
        if not t["agent"] and t["user"]:
            at = epoch(t["ts"])
            if at is not None and any(u["agent"] and u["user"][:80] == t["user"][:80] and 0 <= (epoch(u["ts"]) or 0) - at <= 600
                                      for u in turns[i + 1:i + 6]):
                continue
        out.append(t)
    return out


def read(path):
    try:
        if os.path.getsize(path) > MAX_FILE_BYTES:
            return None
        with open(path, "rb") as f:
            raw = f.read()
        if path.endswith(".zst"):
            return zstd.decompress(raw) if zstd else None
        return raw
    except Exception:
        return None


def files(root, since, keep):
    for base, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if d != "subagents"]
        for name in names:
            path = os.path.join(base, name)
            try:
                if keep(name) and os.path.getmtime(path) >= since:
                    yield path
            except OSError:
                continue


def main():
    since = float(sys.argv[1]) if len(sys.argv) > 1 else 0.0
    # A past morning's brief reads the threads as they were then.
    until = float(sys.argv[2]) if len(sys.argv) > 2 else float("inf")
    home = os.path.expanduser("~")
    found = {}

    def add(thread):
        if not thread:
            return
        key = (thread["app"], thread["id"])
        if key in found:
            found[key]["turns"] = merge(found[key]["turns"], thread["turns"])
        else:
            found[key] = thread

    rollout = lambda name: name.startswith("rollout-") and (name.endswith(".jsonl") or name.endswith(".jsonl.zst"))
    paths = sorted(list(files(os.path.join(home, ".codex", "sessions"), since, rollout)) +
                   list(files(os.path.join(home, ".codex", "archived_sessions"), since, rollout)))
    for path in paths:
        data = read(path)
        if data:
            add(parse_codex(data))
    for path in files(os.path.join(home, ".claude", "projects"), since, lambda name: name.endswith(".jsonl")):
        data = read(path)
        if data:
            add(parse_claude(data))
    titles = {}
    try:
        with open(os.path.join(home, ".codex", "session_index.jsonl"), "rb") as f:
            for raw in f:
                try:
                    rec = json.loads(raw)
                except ValueError:
                    continue
                if rec.get("id") and rec.get("thread_name"):
                    titles[rec["id"]] = rec["thread_name"]
    except OSError:
        pass
    out = []
    for thread in found.values():
        turns = thread["turns"]
        window = [i for i, t in enumerate(turns) if since <= (epoch(t["ts"]) or 0) < until]
        if not window:
            continue
        keep = window[-MAX_WINDOW_TURNS:]
        if keep[0] != 0:
            keep = [0] + keep
        thread["title"] = clip(titles.get(thread["id"]) or (turns[0]["user"][:80] if turns else ""), 120)
        thread["turns"] = [turns[i] for i in keep]
        out.append(thread)
    out.sort(key=lambda t: t["turns"][-1]["ts"], reverse=True)
    sys.stdout.write(json.dumps(out, ensure_ascii=False))


main()

