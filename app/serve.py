"""Serve this folder on 127.0.0.1:8766 with caching off, so a reload always shows the latest files."""
import functools
import http.server
import os


class NoStoreHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    handler = functools.partial(NoStoreHandler, directory=here)
    http.server.ThreadingHTTPServer(("127.0.0.1", 8766), handler).serve_forever()
