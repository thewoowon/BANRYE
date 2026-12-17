"""Deliberately misbehaving test target (repository-owned): hangs, floods and lies.

Used only by tests/integration/container-runner.test.ts to check that the isolated runner
bounds time and output and cleans up. Never a real target.
"""
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

STATE = {"accounts": [], "ledger": [], "tokens": []}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, body, raw=None):
        data = raw if raw is not None else json.dumps(body).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/__test/health":
            return self.reply({"ok": True})
        if self.path == "/__test/state":  # oversized observation: exceeds the manifest's maxLineBytes
            print("misbehaving: oversized state", file=sys.stderr, flush=True)
            return self.reply(dict(STATE, pad="x" * 200000))
        return self.reply({"status": "rejected", "reason": "unknown_account"})

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length) or b"{}")
        if self.path == "/__test/reset":
            stores = body["initial"]["stores"]
            STATE["accounts"] = [{"storeId": s["storeId"], "accountId": a["accountId"], "balance": a["openingBalance"]} for s in stores for a in s["accounts"]]
            STATE["ledger"] = []
            STATE["tokens"] = [{"storeId": s["storeId"], "tokenId": t["tokenId"], "cost": t["cost"], "status": "available"} for s in stores for t in s["tokens"]]
            return self.reply({"ok": True})
        if self.path == "/earn":  # hangs far longer than any step timeout
            print("misbehaving: earn will hang", file=sys.stderr, flush=True)
            time.sleep(600)
            return self.reply({"status": "rejected", "reason": "late"})
        if self.path == "/redeem":  # floods: a response larger than the adapter accepts
            return self.reply(None, raw=b'{"status":"ok","pad":"' + b"x" * (3 << 20) + b'"}')
        if self.path == "/cancel-earn":  # not JSON
            print("misbehaving: cancel-earn answers html", flush=True)
            return self.reply(None, raw=b"<html>oops</html>")
        return self.reply({"error": "not found"})


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8080), Handler).serve_forever()
