"""Tiny static server for the browser preview.

    python3 -m tools.serve [--port 8080] [--host 0.0.0.0]

Serves the letsgo-planet folder so `preview/index.html` can fetch `../assets/*.glb`
directly (no copy step). Adds the MIME types browsers refuse to guess: .glb,
.mjs and .js under a strict-CORS origin. Bind to 0.0.0.0 so the sandbox preview
proxy can reach it, and accept any Host header.
"""
import argparse
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

EXTRA_TYPES = {
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".json": "application/json",
    ".wasm": "application/wasm",
}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def guess_type(self, path):
        ext = os.path.splitext(path)[1].lower()
        return EXTRA_TYPES.get(ext) or super().guess_type(path)

    def end_headers(self):
        # the preview is framed by the sandbox host; do not let the browser
        # block it, and keep caching off while iterating on assets
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "/assets/" in (args[0] if args else ""):
            return
        sys.stderr.write("[serve] " + (fmt % args) + "\n")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--host", default="0.0.0.0")
    a = ap.parse_args(argv)
    srv = ThreadingHTTPServer((a.host, a.port), Handler)
    print(f"[serve] http://localhost:{a.port}/preview/  (root {ROOT})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
