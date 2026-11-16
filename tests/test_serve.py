"""Tests for serve.py: port fallback, local-only binding, no-cache headers."""
import os
import socket
import sys
import threading
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import serve  # noqa: E402


def run():
    results = []

    def check(name, fn):
        try:
            detail = fn()
            results.append((name, True, detail or ""))
        except Exception as err:  # noqa: BLE001 - report any failure
            results.append((name, False, str(err)))

    def busy_port_is_skipped():
        blocker = socket.socket()
        blocker.bind(("127.0.0.1", 0))
        blocker.listen()
        busy = blocker.getsockname()[1]
        try:
            server = serve.create_server(ports=range(busy, busy + 5))
            assert server is not None, "no server created"
            port = server.server_address[1]
            server.server_close()
            assert port != busy, f"bound the busy port {busy}"
            return f"port {busy} busy -> used {port}"
        finally:
            blocker.close()

    def all_busy_returns_none():
        blocker = socket.socket()
        blocker.bind(("127.0.0.1", 0))
        blocker.listen()
        busy = blocker.getsockname()[1]
        try:
            assert serve.create_server(ports=[busy]) is None, "expected None when every port is busy"
        finally:
            blocker.close()

    def serves_files_locally_without_cache():
        server = serve.create_server(ports=[0])
        assert server.server_address[0] == "127.0.0.1", f"bound to {server.server_address[0]}, not localhost only"
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            port = server.server_address[1]
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/index.html", timeout=10) as r:
                assert r.status == 200, f"status {r.status}"
                assert r.headers.get("Cache-Control") == "no-store", "missing no-store header"
                body = r.read().decode("utf-8")
                assert "<title>World Weather Map</title>" in body, "unexpected page"
            return f"index.html served on 127.0.0.1:{port}"
        finally:
            server.shutdown()
            server.server_close()

    check("serve.py skips a busy port", busy_port_is_skipped)
    check("serve.py gives up cleanly when every port is busy", all_busy_returns_none)
    check("serve.py serves the app on localhost only, with no-store caching", serves_files_locally_without_cache)
    return results


if __name__ == "__main__":
    for name, ok, detail in run():
        print("PASS" if ok else "FAIL", name, "-", detail)
