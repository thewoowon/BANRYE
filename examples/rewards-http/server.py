"""Example target: the synthetic rewards policy as a small HTTP service (BANRYE M3 example).

Written from docs/rewards-domain.md (contract v2) as an ordinary HTTP service would be, not
derived from the TypeScript fixture. It is repository-owned example code; BANRYE treats it like
any external target: it runs only inside the isolated container runner, after approval.

Business API:  POST /earn, POST /redeem, POST /cancel-earn, GET /accounts/<store>/<account>
Test API:      GET /__test/health, POST /__test/reset {initial}, GET /__test/state (domain projection)
Variants (for demonstrations): --variant duplicate-credit  (earn retries bypass idempotency)
"""
import json
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

MAX_EARN = 100000
VARIANT = "correct"


class Store:
    def __init__(self, initial):
        self.accounts = {}
        self.tokens = {}
        self.ledger = []
        self.idempotency = {}
        self.earns = {}
        self.cancelled = set()
        self.next_entry = 1
        for store in initial["stores"]:
            for a in store["accounts"]:
                self.accounts[(store["storeId"], a["accountId"])] = {"storeId": store["storeId"], "accountId": a["accountId"], "balance": a["openingBalance"]}
            for t in store["tokens"]:
                self.tokens[(store["storeId"], t["tokenId"])] = {"storeId": store["storeId"], "tokenId": t["tokenId"], "cost": t["cost"], "status": "available"}

    def append(self, store_id, account_id, kind, amount, token_id=None, reverses=None):
        entry_id = "e%d" % self.next_entry
        self.next_entry += 1
        self.ledger.append({"entryId": entry_id, "storeId": store_id, "accountId": account_id, "kind": kind, "amount": amount, "tokenId": token_id, "reverses": reverses})
        return entry_id

    def bound(self, op, s, a, key, payload):
        prior = self.idempotency.get((op, s, a, key))
        if prior is None:
            return None
        if prior["payload"] != payload:
            return {"status": "rejected", "reason": "idempotency_conflict"}
        return {"status": "ok", "entryId": prior["entryId"], "replayed": True}

    def earn(self, s, a, amount, key):
        account = self.accounts.get((s, a))
        if account is None:
            return {"status": "rejected", "reason": "unknown_account"}
        if VARIANT != "duplicate-credit":
            prior = self.bound("earn", s, a, key, {"amount": amount})
            if prior:
                return prior
        if type(amount) is not int or amount < 1 or amount > MAX_EARN:
            return {"status": "rejected", "reason": "invalid_amount"}
        entry_id = self.append(s, a, "earn", amount)
        account["balance"] += amount
        self.idempotency[("earn", s, a, key)] = {"payload": {"amount": amount}, "entryId": entry_id}
        self.earns.setdefault((s, a, key), {"entryId": entry_id, "amount": amount})
        return {"status": "ok", "entryId": entry_id, "replayed": False}

    def redeem(self, s, a, token_id, key):
        account = self.accounts.get((s, a))
        if account is None:
            return {"status": "rejected", "reason": "unknown_account"}
        prior = self.bound("redeem", s, a, key, {"tokenId": token_id})
        if prior:
            return prior
        token = self.tokens.get((s, token_id))
        if token is None:
            return {"status": "rejected", "reason": "unknown_token"}
        if token["status"] != "available":
            return {"status": "rejected", "reason": "token_consumed"}
        if account["balance"] < token["cost"]:
            return {"status": "rejected", "reason": "insufficient_points"}
        token["status"] = "consumed"
        account["balance"] -= token["cost"]
        entry_id = self.append(s, a, "redeem", -token["cost"], token_id=token_id)
        self.idempotency[("redeem", s, a, key)] = {"payload": {"tokenId": token_id}, "entryId": entry_id}
        return {"status": "ok", "entryId": entry_id, "replayed": False}

    def cancel_earn(self, s, a, earn_key, key):
        account = self.accounts.get((s, a))
        if account is None:
            return {"status": "rejected", "reason": "unknown_account"}
        prior = self.bound("cancelEarn", s, a, key, {"earnRequestKey": earn_key})
        if prior:
            return prior
        earn = self.earns.get((s, a, earn_key))
        if earn is None:
            return {"status": "rejected", "reason": "unknown_earn"}
        if earn["entryId"] in self.cancelled:
            return {"status": "rejected", "reason": "already_cancelled"}
        if account["balance"] < earn["amount"]:
            return {"status": "rejected", "reason": "would_overdraw"}
        self.cancelled.add(earn["entryId"])
        account["balance"] -= earn["amount"]
        entry_id = self.append(s, a, "cancel", -earn["amount"], reverses=earn["entryId"])
        self.idempotency[("cancelEarn", s, a, key)] = {"payload": {"earnRequestKey": earn_key}, "entryId": entry_id}
        return {"status": "ok", "entryId": entry_id, "replayed": False}

    def query(self, s, a):
        account = self.accounts.get((s, a))
        if account is None:
            return {"status": "rejected", "reason": "unknown_account"}
        return {"status": "ok", "balance": account["balance"]}

    def projection(self):
        return {
            "accounts": [dict(v) for v in self.accounts.values()],
            "ledger": [dict(r) for r in self.ledger],
            "tokens": [dict(v) for v in self.tokens.values()],
        }


STATE = {"store": None}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # keep stdout/stderr quiet
        pass

    def reply(self, status, body):
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        length = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(length) or b"{}")

    def do_GET(self):
        parts = [p for p in self.path.split("/") if p]
        if self.path == "/__test/health":
            return self.reply(200, {"ok": True})
        if self.path == "/__test/state":
            return self.reply(200, STATE["store"].projection())
        if len(parts) == 3 and parts[0] == "accounts":
            return self.reply(200, STATE["store"].query(parts[1], parts[2]))
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        b = self.body()
        st = STATE["store"]
        if self.path == "/__test/reset":
            STATE["store"] = Store(b["initial"])
            return self.reply(200, {"ok": True})
        if self.path == "/earn":
            return self.reply(200, st.earn(b["storeId"], b["accountId"], b["amount"], b["requestKey"]))
        if self.path == "/redeem":
            return self.reply(200, st.redeem(b["storeId"], b["accountId"], b["tokenId"], b["requestKey"]))
        if self.path == "/cancel-earn":
            return self.reply(200, st.cancel_earn(b["storeId"], b["accountId"], b["earnRequestKey"], b["requestKey"]))
        self.reply(404, {"error": "not found"})


if __name__ == "__main__":
    if "--variant" in sys.argv:
        VARIANT = sys.argv[sys.argv.index("--variant") + 1]
    STATE["store"] = Store({"stores": []})
    HTTPServer(("127.0.0.1", 8080), Handler).serve_forever()
