"""Local server for the World Weather app.

Serves this folder on http://localhost (first free port from 8000) and opens
the browser. Stop it with Ctrl+C or by closing the console window — nothing
keeps running in the background afterwards.
"""
import functools
import http.server
import os
import sys
import threading
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
HOST = "127.0.0.1"  # only reachable from this PC, not the local network
PORTS = range(8000, 8020)


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # Always serve the latest files after edits (no stale browser cache).
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass  # keep the console clean


class Server(http.server.ThreadingHTTPServer):
    # On Windows, SO_REUSEADDR lets two servers bind the same port silently.
    # Disable it so a busy port is detected and we move on to the next one.
    allow_reuse_address = False
    daemon_threads = True


def create_server(ports=PORTS, host=HOST):
    """Bind to the first free port in `ports` (0 = any free port); None if all are busy."""
    handler = functools.partial(Handler, directory=ROOT)
    for port in ports:
        try:
            return Server((host, port), handler)
        except OSError:
            continue
    return None


def main():
    server = create_server()
    if server is None:
        print(f"No free port between {PORTS.start} and {PORTS.stop - 1}.")
        return 1

    url = f"http://localhost:{server.server_address[1]}/"
    print("World Weather is running at", url)
    print("Close this window (or press Ctrl+C) to stop the server.")
    threading.Timer(0.5, webbrowser.open, args=(url,)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        print("Server stopped.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
