"""Ask LocalDeck for GPU memory before loading a model.

    from localdeck_gpu import vram

    with vram(6000, client="my-trainer"):
        model = load_model()          # LocalDeck may unload lower-priority models first
        run(model)

Standard library only. Talks to http://127.0.0.1:8800 (override with LOCALDECK_URL).
Local programs on the same machine need no token; set LOCALDECK_TOKEN when calling
from elsewhere. If LocalDeck is not running, the block runs anyway (fail open) unless
strict=True.
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.request
from contextlib import contextmanager

URL = os.environ.get("LOCALDECK_URL", "http://127.0.0.1:8800").rstrip("/")


class VramUnavailable(RuntimeError):
    pass


def _call(method: str, path: str, body: dict | None = None, timeout: float = 30):
    headers = {"content-type": "application/json"}
    token = os.environ.get("LOCALDECK_TOKEN")
    if token:
        headers["authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(URL + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def request(mb: int, client: str, priority: int | None = None, ttl_sec: int = 600, owner: str | None = None,
            gpu: int | str | None = None):
    body = {"client": client, "mb": int(mb), "ttlSec": int(ttl_sec)}
    if priority is not None:
        body["priority"] = int(priority)
    if owner:
        body["owner"] = owner
    if gpu is not None:
        body["gpu"] = gpu
    return _call("POST", "/api/gpu/lease", body)


def release(lease_id: str):
    return _call("DELETE", f"/api/gpu/lease/{lease_id}")


def report_oom(client: str, message: str = "", tried_mb: int | None = None, service: str | None = None):
    """Tell LocalDeck this program ran out of VRAM. Returns its suggestions, or None if it isn't running."""
    body = {"client": client, "message": str(message)[:300]}
    if tried_mb:
        body["triedMB"] = int(tried_mb)
    if service:
        body["service"] = service
    try:
        return _call("POST", "/api/gpu/oom", body)[1]
    except (urllib.error.URLError, OSError):
        return None


@contextmanager
def vram(mb: int, client: str = "python", priority: int | None = None, wait: float = 600,
         ttl_sec: int = 600, strict: bool = False, owner: str | None = None,
         gpu: int | str | None = None):
    """Hold a VRAM lease for the duration of the block, renewing it in the background.

    gpu: a GPU number, or "auto" to let LocalDeck choose; lease["gpu"] says which one it is.
    """
    deadline = time.monotonic() + wait
    lease = None
    while True:
        try:
            status, res = request(mb, client, priority, ttl_sec, owner, gpu)
        except (urllib.error.URLError, OSError) as e:
            if strict:
                raise VramUnavailable(f"LocalDeck unreachable: {e}") from e
            yield None
            return
        if res.get("decision", "").startswith("grant"):
            lease = res["lease"]
            break
        if time.monotonic() >= deadline:
            raise VramUnavailable(res.get("reason") or f"no VRAM after {wait:.0f}s (short {res.get('shortMB')} MB)")
        time.sleep(min(res.get("retryAfterSec", 15), max(1, deadline - time.monotonic())))

    stop = threading.Event()

    def keep_alive():
        while not stop.wait(max(30, ttl_sec / 3)):
            try:
                _call("POST", f"/api/gpu/lease/{lease['id']}/renew", {"ttlSec": ttl_sec})
            except Exception:
                pass

    t = threading.Thread(target=keep_alive, daemon=True)
    t.start()
    try:
        yield lease
    finally:
        stop.set()
        try:
            release(lease["id"])
        except Exception:
            pass


if __name__ == "__main__":
    import sys
    mb = int(sys.argv[1]) if len(sys.argv) > 1 else 1000
    with vram(mb, client="localdeck_gpu-cli", wait=60) as lease:
        print("granted" if lease else "LocalDeck not running; continuing", lease)
