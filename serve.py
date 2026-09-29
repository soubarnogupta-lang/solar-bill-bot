#!/usr/bin/env python3
"""
Solar Bill Explainer — local server.

Python 3.8+, standard library only. Nothing to install.

    python3 serve.py                 # http://localhost:8000
    python3 serve.py --port 9000
    python3 serve.py --vendor        # download pdf.js locally, then run offline
    python3 serve.py --no-browser    # don't open a browser window

Bills are read entirely in the browser. Nothing is uploaded anywhere and this
server never sees a bill file — it only serves the page.
"""
import argparse, http.server, os, socket, socketserver, sys, threading, webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
# Serves the built single-file app. Run `node build.js` first if it isn't
# there — there is no second copy of the app to fall back to.
PAGE = "dist/index.html"

PDFJS = "3.11.174"
VENDOR_FILES = {
    "pdf.min.js":        f"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/{PDFJS}/pdf.min.js",
    "pdf.worker.min.js": f"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/{PDFJS}/pdf.worker.min.js",
}


def vendor():
    """Download pdf.js into ./vendor so the app works with no internet."""
    import urllib.request
    out = HERE / "vendor"
    out.mkdir(exist_ok=True)
    for name, url in VENDOR_FILES.items():
        dest = out / name
        if dest.exists():
            print(f"  already have  vendor/{name}")
            continue
        print(f"  downloading   vendor/{name} ...", end=" ", flush=True)
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                dest.write_bytes(r.read())
            print(f"{dest.stat().st_size // 1024} KB")
        except Exception as e:
            print(f"FAILED ({e})")
            print("\n  Download these two files manually into ./vendor/ :")
            for n, u in VENDOR_FILES.items():
                print(f"    {u}")
            return False
    print("\n  Done. The page now falls back to ./vendor/ if the CDN is unreachable.")
    print("  Note: web fonts still come from Google. Without internet the app")
    print("  works fine and falls back to your system font.\n")
    return True


def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return None


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(HERE), **kw)

    def end_headers(self):
        # always serve the newest edit, never a stale cached copy
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            self.path = "/" + PAGE
        return super().do_GET()

    def log_message(self, fmt, *args):
        if "GET" in (args[0] if args else ""):
            sys.stdout.write(f"  · {args[0]}\n")


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    ap = argparse.ArgumentParser(add_help=True)
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--vendor", action="store_true", help="download pdf.js for offline use")
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()

    if args.vendor:
        print("\nVendoring pdf.js for offline use:\n")
        vendor()

    if not (HERE / PAGE).exists():
        sys.exit(f"Can't find {PAGE} (looked in {HERE}). Run `node build.js` to build it.")

    port = args.port
    for _ in range(20):
        try:
            httpd = Server(("0.0.0.0", port), Handler)
            break
        except OSError:
            port += 1
    else:
        sys.exit("No free port found.")

    local = f"http://localhost:{port}/"
    ip = lan_ip()

    print("\n  Solar Bill Explainer — running locally")
    print(f"  This machine   {local}")
    if ip:
        print(f"  Same network   http://{ip}:{port}/    (agents on your LAN/VPN)")
    print("\n  Bills are parsed in the browser. This server never receives a bill file.")
    print("  Ctrl-C to stop.\n")

    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(local)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.\n")


if __name__ == "__main__":
    main()
