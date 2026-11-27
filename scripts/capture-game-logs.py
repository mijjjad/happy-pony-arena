#!/usr/bin/env python3
"""Watch and archive Pixel Gun 3D client logs in real time.

This program does NOT capture the screen. It only reads files the game writes:
- Player.log
- Player-prev.log
- any other top-level *.log in the game's LocalLow folder
- session_outcome.json

It stores:
- full initial/final snapshots
- an append-only stream of every new log chunk
- a JSONL history of session_outcome.json changes

Usage:
  python capture-game-logs.py --out captures/log-session-...
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

LOCAL_LOW = Path(os.path.expanduser(r"~\AppData\LocalLow\Pixel Gun Team\Pixel Gun 3D"))
SESSION_JSON = LOCAL_LOW / "session_outcome.json"
PLAYER_LOG = LOCAL_LOW / "Player.log"
PLAYER_PREV_LOG = LOCAL_LOW / "Player-prev.log"


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def append_jsonl(path: Path, obj: dict) -> None:
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False) + "\n")


def safe_stat(path: Path) -> os.stat_result | None:
    try:
        return path.stat()
    except FileNotFoundError:
        return None
    except OSError:
        return None


@dataclass
class FileCursor:
    path: Path
    offset: int = 0
    size: int = 0
    mtime_ns: int = 0
    last_error_at: float = 0.0
    missing: bool = False

    def reset_to_end(self) -> None:
        st = safe_stat(self.path)
        if st is None:
            self.offset = 0
            self.size = 0
            self.mtime_ns = 0
            self.missing = True
            return
        self.offset = st.st_size
        self.size = st.st_size
        self.mtime_ns = st.st_mtime_ns
        self.missing = False


def snapshot(src: Path, dst: Path) -> bool:
    try:
        st = safe_stat(src)
        if st is None:
            return False
        shutil.copy2(src, dst)
        return True
    except OSError:
        return False


def stream_header(path: Path, cursor: FileCursor, note: str = "") -> str:
    st = safe_stat(path)
    size = st.st_size if st else -1
    suffix = f" {note}" if note else ""
    return f"\n===== {now_iso()} file={path.name} offset={cursor.offset} size={size}{suffix} =====\n"


def read_new_chunk(cursor: FileCursor, stream_path: Path, events_path: Path) -> None:
    st = safe_stat(cursor.path)
    if st is None:
        if not cursor.missing:
            cursor.missing = True
            append_jsonl(events_path, {"ts": now_iso(), "event": "missing", "file": cursor.path.name})
        return
    cursor.missing = False

    # Truncation or rotation: start a new segment.
    if st.st_size < cursor.offset:
        cursor.offset = 0
        cursor.size = st.st_size
        cursor.mtime_ns = st.st_mtime_ns
        with stream_path.open("a", encoding="utf-8") as f:
            f.write(stream_header(cursor.path, cursor, "TRUNCATED_OR_ROTATED"))
        append_jsonl(
            events_path,
            {"ts": now_iso(), "event": "truncated_or_rotated", "file": cursor.path.name, "size": st.st_size},
        )

    # No new bytes.
    if st.st_size == cursor.offset:
        cursor.size = st.st_size
        cursor.mtime_ns = st.st_mtime_ns
        return

    try:
        with cursor.path.open("rb") as f:
            f.seek(cursor.offset)
            data = f.read(st.st_size - cursor.offset)
        cursor.offset = st.st_size
        cursor.size = st.st_size
        cursor.mtime_ns = st.st_mtime_ns
    except OSError as exc:
        # Log files can be briefly locked by Unity. Retry on the next poll.
        if time.monotonic() - cursor.last_error_at >= 5:
            append_jsonl(
                events_path,
                {"ts": now_iso(), "event": "read_error", "file": cursor.path.name, "error": repr(exc)},
            )
            cursor.last_error_at = time.monotonic()
        return

    text = data.decode("utf-8", errors="replace")
    with stream_path.open("a", encoding="utf-8") as f:
        f.write(stream_header(cursor.path, cursor))
        f.write(text)
        if not text.endswith("\n"):
            f.write("\n")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="", help="output directory")
    parser.add_argument("--interval", type=float, default=0.5, help="poll interval in seconds")
    parser.add_argument("--snapshot-every", type=float, default=30.0)
    parser.add_argument("--probe", action="store_true", help="print current log files and exit")
    args = parser.parse_args()

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    out_dir = Path(args.out) if args.out else Path("captures") / f"log-session-{stamp}"
    out_dir = out_dir.resolve()
    (out_dir / "streams").mkdir(parents=True, exist_ok=True)
    (out_dir / "snapshots").mkdir(parents=True, exist_ok=True)

    targets = [PLAYER_LOG, PLAYER_PREV_LOG, SESSION_JSON]
    targets.extend(sorted(p for p in LOCAL_LOW.glob("*.log") if p not in targets))

    if args.probe:
        info = []
        for p in targets:
            st = safe_stat(p)
            info.append({"path": str(p), "exists": st is not None, "size": st.st_size if st else None})
        print(json.dumps({"ok": True, "local_low": str(LOCAL_LOW), "files": info}, ensure_ascii=False, indent=2))
        return 0

    meta = {
        "started_at": now_iso(),
        "out_dir": str(out_dir),
        "local_low": str(LOCAL_LOW),
        "targets": [str(p) for p in targets],
    }
    (out_dir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "capture.pid").write_text(str(os.getpid()), encoding="utf-8")
    append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "start", **meta})

    # Preserve the state before the match.
    for p in targets:
        if p.exists():
            snapshot(p, out_dir / "snapshots" / f"{p.name}.initial")
    append_jsonl(
        out_dir / "events.jsonl",
        {
            "ts": now_iso(),
            "event": "initial_sizes",
            "sizes": {p.name: (safe_stat(p).st_size if safe_stat(p) else None) for p in targets},
        },
    )

    log_cursors = []
    for p in targets:
        if p.suffix.lower() == ".log" and p.name.lower() not in {"session_outcome.json"}:
            c = FileCursor(path=p)
            c.reset_to_end()
            log_cursors.append(c)
            (out_dir / "streams" / f"{p.name}.stream.txt").touch()

    # session_outcome.json is appended as complete JSON records, not byte-deltas.
    last_session_raw = ""
    if SESSION_JSON.exists():
        try:
            last_session_raw = SESSION_JSON.read_text(encoding="utf-8", errors="replace")
            append_jsonl(
                out_dir / "session_outcome.jsonl",
                {"ts": now_iso(), "session": json.loads(last_session_raw)},
            )
        except Exception:
            last_session_raw = ""

    print(json.dumps({"ok": True, "out_dir": str(out_dir), "targets": [str(p) for p in targets]}, ensure_ascii=False), flush=True)

    last_snapshot = time.monotonic()
    last_snapshot_sizes: dict[str, int] = {}
    last_session_check = 0.0

    try:
        while True:
            if (out_dir / "stop.flag").exists():
                append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "stop_flag"})
                break

            for c in log_cursors:
                read_new_chunk(c, out_dir / "streams" / f"{c.path.name}.stream.txt", out_dir / "events.jsonl")

            if time.monotonic() - last_session_check >= 1.0:
                last_session_check = time.monotonic()
                if SESSION_JSON.exists():
                    try:
                        raw = SESSION_JSON.read_text(encoding="utf-8", errors="replace")
                        if raw != last_session_raw:
                            last_session_raw = raw
                            append_jsonl(
                                out_dir / "session_outcome.jsonl",
                                {"ts": now_iso(), "session": json.loads(raw)},
                            )
                            append_jsonl(
                                out_dir / "events.jsonl",
                                {"ts": now_iso(), "event": "session_changed", "session": json.loads(raw)},
                            )
                    except Exception as exc:
                        append_jsonl(
                            out_dir / "events.jsonl",
                            {"ts": now_iso(), "event": "session_read_error", "error": repr(exc)},
                        )

            if time.monotonic() - last_snapshot >= args.snapshot_every:
                last_snapshot = time.monotonic()
                for p in targets:
                    st = safe_stat(p)
                    if st is None:
                        continue
                    if last_snapshot_sizes.get(p.name) != st.st_size:
                        last_snapshot_sizes[p.name] = st.st_size
                        snapshot(p, out_dir / "snapshots" / f"{p.name}.{datetime.now().strftime('%H%M%S')}")

            time.sleep(max(0.1, args.interval))
    except KeyboardInterrupt:
        append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "interrupt"})
    finally:
        for p in targets:
            if p.exists():
                snapshot(p, out_dir / "snapshots" / f"{p.name}.final")
        (out_dir / "meta.end.json").write_text(
            json.dumps({"ended_at": now_iso()}, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "end"})

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
