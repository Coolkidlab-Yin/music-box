"""Music Box local server, meant to run windowless under pythonw (started by start-music-box.cmd).

Serves the player's static files and keeps one shared copy of the playlists so the PC and the phone see the same
lists: GET /api/playlists returns {"rev", "playlists"}; PUT replaces them, but only when the If-Match header carries
the revision the client last saw, so a device holding stale data cannot overwrite another device's edits.

Usage: pythonw serve.pyw [port] [data_dir]   (both optional; tests pass their own so they never touch real data)
"""
import functools
import http.server
import json
import os
import re
import sys
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
DATA_DIR = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "data")
STORE = os.path.join(DATA_DIR, "playlists.json")
API = "/api/playlists"
MAX_BODY = 5 * 1024 * 1024
VIDEO_ID = re.compile(r"[\w-]{11}", re.ASCII)
# Only answer when addressed by a name we expect: a bare machine name (localhost, or the Tailscale short name such as
# "node"), 127.0.0.1, or this machine's full Tailscale name. A hostile web page that points its own domain at 127.0.0.1
# (DNS rebinding) arrives with that dotted domain in the Host header and is refused.
ALLOWED_HOST = re.compile(r"([a-z0-9-]+|127\.0\.0\.1|[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net)(:\d+)?", re.IGNORECASE)
lock = threading.Lock()


def read_store():
    """Current {"rev", "playlists"}. A missing file is an empty store; a corrupt one raises so nobody overwrites it."""
    try:
        with open(STORE, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {"rev": 0, "playlists": []}


def write_store(store):
    """Write via a temp file so a crash never leaves half a file, and keep the previous version as .bak."""
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = STORE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(store, f, ensure_ascii=False)
    if os.path.exists(STORE):
        os.replace(STORE, STORE + ".bak")
    os.replace(tmp, STORE)


def clean(playlists):
    """Rebuild the uploaded playlists keeping only known fields; raise ValueError when the shape is wrong."""
    if not isinstance(playlists, list):
        raise ValueError("playlists must be a list")
    out = []
    for p in playlists:
        if not isinstance(p, dict) or not all(isinstance(p.get(k), str) and p[k] for k in ("id", "name")):
            raise ValueError("bad playlist")
        if not isinstance(p.get("tracks"), list):
            raise ValueError("bad playlist tracks")
        tracks = []
        for t in p["tracks"]:
            if not isinstance(t, dict) or not isinstance(t.get("id"), str) or not VIDEO_ID.fullmatch(t["id"]):
                raise ValueError("bad track")
            title, channel = t.get("title"), t.get("channel")
            tracks.append(
                {
                    "id": t["id"],
                    "title": title[:300] if isinstance(title, str) else t["id"],
                    "channel": channel[:200] if isinstance(channel, str) else "",
                }
            )
        out.append({"id": p["id"][:64], "name": p["name"][:40], "tracks": tracks})
    return out


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass  # pythonw has no stderr; the default logger would crash every request

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")  # reopening the window always picks up edited files
        super().end_headers()

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def host_ok(self):
        return bool(ALLOWED_HOST.fullmatch(self.headers.get("Host", "")))

    def do_GET(self):
        if not self.host_ok():
            return self.send_json(403, {"error": "unexpected host"})
        if self.path.split("?")[0] != API:
            return super().do_GET()
        with lock:
            store = read_store()
        return self.send_json(200, store)

    def do_PUT(self):
        if not self.host_ok():
            return self.send_json(403, {"error": "unexpected host"})
        if self.path != API:
            return self.send_json(404, {"error": "not found"})
        # Requiring JSON plus If-Match also means a cross-site page cannot send this without a CORS preflight,
        # which this server never approves.
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
            return self.send_json(415, {"error": "expected application/json"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if not 0 < length <= MAX_BODY:
                return self.send_json(413, {"error": "bad length"})
            playlists = clean(json.loads(self.rfile.read(length).decode("utf-8")))
        except ValueError as e:  # includes bad JSON and bad UTF-8
            return self.send_json(400, {"error": str(e)})
        with lock:
            store = read_store()
            if self.headers.get("If-Match") != str(store["rev"]):
                return self.send_json(409, {"rev": store["rev"]})
            store = {"rev": store["rev"] + 1, "playlists": playlists}
            write_store(store)
        return self.send_json(200, {"rev": store["rev"]})


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = False  # a second copy fails to bind and exits, so repeat launches never pile up


if __name__ == "__main__":
    Server(("127.0.0.1", PORT), functools.partial(Handler, directory=HERE)).serve_forever()
