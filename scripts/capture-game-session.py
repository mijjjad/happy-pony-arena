#!/usr/bin/env python3
"""Capture the Pixel Gun 3D window while a match is played.

This is a diagnostic recorder, not a game-memory reader:
- captures only the game window rectangle
- only while the game window is foreground
- saves JPEG frames plus snapshots of the game's own Player.log
- never injects into the game, never reads process memory

Usage:
  python capture-game-session.py --out captures/session-...
  python capture-game-session.py --once
"""

from __future__ import annotations

import argparse
import ctypes
import ctypes.wintypes as wt
import json
import os
import shutil
import sys
import time
from datetime import datetime
from pathlib import Path

from PIL import ImageGrab

GAME_TITLE = "Pixel Gun 3D"
LOCAL_LOW = Path(os.path.expanduser(r"~\AppData\LocalLow\Pixel Gun Team\Pixel Gun 3D"))
PLAYER_LOG = LOCAL_LOW / "Player.log"
PLAYER_PREV_LOG = LOCAL_LOW / "Player-prev.log"
SESSION_JSON = LOCAL_LOW / "session_outcome.json"

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

# Make ImageGrab coordinates match physical pixels on high-DPI displays.
try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception:
    try:
        user32.SetProcessDPIAware()
    except Exception:
        pass


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def find_game_window() -> int | None:
    candidates: list[int] = []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, wt.HWND, wt.LPARAM)
    def enum_proc(hwnd, _lparam):
        try:
            if not user32.IsWindowVisible(hwnd):
                return True
            length = user32.GetWindowTextLengthW(hwnd)
            if length <= 0:
                return True
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            title = buf.value
            if GAME_TITLE.lower() in title.lower():
                candidates.append(hwnd)
        except Exception:
            pass
        return True

    user32.EnumWindows(enum_proc, 0)

    best = None
    best_area = -1
    for hwnd in candidates:
        rect = wt.RECT()
        if not user32.GetWindowRect(hwnd, ctypes.byref(rect)):
            continue
        width = max(0, rect.right - rect.left)
        height = max(0, rect.bottom - rect.top)
        area = width * height
        if area > best_area:
            best = hwnd
            best_area = area
    return best


def window_rect(hwnd: int) -> tuple[int, int, int, int]:
    rect = wt.RECT()
    if not user32.GetWindowRect(hwnd, ctypes.byref(rect)):
        raise ctypes.WinError()
    return rect.left, rect.top, rect.right, rect.bottom


def window_title(hwnd: int) -> str:
    length = user32.GetWindowTextLengthW(hwnd)
    buf = ctypes.create_unicode_buffer(length + 1)
    user32.GetWindowTextW(hwnd, buf, length + 1)
    return buf.value


def window_pid(hwnd: int) -> int:
    pid = wt.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return int(pid.value)


def is_game_foreground(hwnd: int) -> bool:
    fg = user32.GetForegroundWindow()
    if not fg:
        return False
    if fg == hwnd:
        return True
    # GA_ROOT = 2. The foreground window can be a child of the game window.
    try:
        return int(user32.GetAncestor(fg, 2)) == int(hwnd)
    except Exception:
        return False


def foreground_title() -> str:
    fg = user32.GetForegroundWindow()
    if not fg:
        return ""
    return window_title(fg)


def read_json(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8", errors="replace"))
    except Exception:
        return {}


def copy_if_possible(src: Path, dst: Path) -> bool:
    try:
        if src.exists():
            shutil.copy2(src, dst)
            return True
    except Exception:
        return False
    return False


def append_jsonl(path: Path, obj: dict) -> None:
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False) + "\n")


def capture_once(hwnd: int, out_dir: Path, index: int, max_width: int, quality: int) -> dict:
    left, top, right, bottom = window_rect(hwnd)
    width = right - left
    height = bottom - top
    if width <= 0 or height <= 0:
        raise RuntimeError(f"bad window rect: {(left, top, right, bottom)}")

    image = ImageGrab.grab(bbox=(left, top, right, bottom), all_screens=True)
    if image.width > max_width:
        ratio = max_width / image.width
        image = image.resize((max_width, max(1, int(image.height * ratio))), resample=1)

    frame_path = out_dir / "frames" / f"frame_{index:06d}_{datetime.now().strftime('%H%M%S')}.jpg"
    image.convert("RGB").save(frame_path, "JPEG", quality=quality, optimize=True)
    return {
        "index": index,
        "path": str(frame_path),
        "window_rect": [left, top, right, bottom],
        "image_size": [image.width, image.height],
        "foreground": is_game_foreground(hwnd),
        "foreground_title": foreground_title(),
        "session": read_json(SESSION_JSON),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="", help="output directory")
    parser.add_argument("--interval", type=float, default=2.0, help="seconds between frames")
    parser.add_argument("--max-width", type=int, default=1280)
    parser.add_argument("--quality", type=int, default=78)
    parser.add_argument("--once", action="store_true", help="capture one frame and exit")
    args = parser.parse_args()

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    out_dir = Path(args.out) if args.out else Path("captures") / f"session-{stamp}"
    out_dir = out_dir.resolve()
    (out_dir / "frames").mkdir(parents=True, exist_ok=True)
    (out_dir / "logs").mkdir(parents=True, exist_ok=True)

    hwnd = find_game_window()
    if not hwnd:
        print(json.dumps({"ok": False, "error": "Pixel Gun 3D window not found"}, ensure_ascii=False))
        return 2

    meta = {
        "started_at": now_iso(),
        "out_dir": str(out_dir),
        "hwnd": hwnd,
        "pid": window_pid(hwnd),
        "title": window_title(hwnd),
        "window_rect": list(window_rect(hwnd)),
        "local_low": str(LOCAL_LOW),
        "player_log": str(PLAYER_LOG),
    }
    (out_dir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "capture.pid").write_text(str(os.getpid()), encoding="utf-8")
    append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "start", **meta})

    copy_if_possible(PLAYER_LOG, out_dir / "logs" / "Player-initial.log")
    copy_if_possible(PLAYER_PREV_LOG, out_dir / "logs" / "Player-prev-initial.log")

    print(json.dumps({"ok": True, "out_dir": str(out_dir), "hwnd": hwnd}, ensure_ascii=False), flush=True)

    if args.once:
        try:
            info = capture_once(hwnd, out_dir, 1, args.max_width, args.quality)
            append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "frame", **info})
            print(json.dumps({"ok": True, "frame": info}, ensure_ascii=False), flush=True)
            return 0
        except Exception as exc:
            print(json.dumps({"ok": False, "error": repr(exc)}, ensure_ascii=False), flush=True)
            return 1

    last_session_raw = ""
    frame_index = 0
    last_snapshot = 0.0
    last_log_size = -1

    try:
        while True:
            if (out_dir / "stop.flag").exists():
                append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "stop_flag"})
                break

            hwnd = find_game_window() or hwnd
            if not user32.IsWindow(hwnd):
                append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "window_lost"})
                time.sleep(1)
                continue

            if user32.IsIconic(hwnd):
                time.sleep(args.interval)
                continue

            # Capture only the game window and only while it is foreground.
            if not is_game_foreground(hwnd):
                if time.monotonic() - last_snapshot >= 5:
                    append_jsonl(
                        out_dir / "session.jsonl",
                        {
                            "ts": now_iso(),
                            "event": "not_foreground",
                            "foreground_title": foreground_title(),
                            "player_log_size": PLAYER_LOG.stat().st_size if PLAYER_LOG.exists() else None,
                            "session": read_json(SESSION_JSON),
                        },
                    )
                    last_snapshot = time.monotonic()
                time.sleep(args.interval)
                continue

            frame_index += 1
            try:
                info = capture_once(hwnd, out_dir, frame_index, args.max_width, args.quality)
                append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "frame", **info})
            except Exception as exc:
                append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "frame_error", "error": repr(exc)})

            if time.monotonic() - last_snapshot >= 5:
                player_size = PLAYER_LOG.stat().st_size if PLAYER_LOG.exists() else None
                prev_size = PLAYER_PREV_LOG.stat().st_size if PLAYER_PREV_LOG.exists() else None
                session = read_json(SESSION_JSON)
                session_raw = json.dumps(session, ensure_ascii=False, sort_keys=True)
                append_jsonl(
                    out_dir / "session.jsonl",
                    {
                        "ts": now_iso(),
                        "event": "snapshot",
                        "frame_index": frame_index,
                        "player_log_size": player_size,
                        "player_prev_size": prev_size,
                        "foreground_title": foreground_title(),
                        "session": session,
                    },
                )
                if session_raw != last_session_raw:
                    append_jsonl(
                        out_dir / "events.jsonl",
                        {"ts": now_iso(), "event": "session_changed", "session": session},
                    )
                    last_session_raw = session_raw

                # Keep a live copy of the client log. This is diagnostic only.
                if player_size and player_size != last_log_size:
                    copy_if_possible(PLAYER_LOG, out_dir / "logs" / "Player-live.log")
                    last_log_size = player_size
                copy_if_possible(PLAYER_PREV_LOG, out_dir / "logs" / "Player-prev-live.log")
                last_snapshot = time.monotonic()

            time.sleep(max(0.2, args.interval))
    except KeyboardInterrupt:
        append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "interrupt"})
    finally:
        copy_if_possible(PLAYER_LOG, out_dir / "logs" / "Player-final.log")
        copy_if_possible(PLAYER_PREV_LOG, out_dir / "logs" / "Player-prev-final.log")
        (out_dir / "meta.end.json").write_text(
            json.dumps({"ended_at": now_iso(), "frames": frame_index}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        append_jsonl(out_dir / "events.jsonl", {"ts": now_iso(), "event": "end", "frames": frame_index})

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
