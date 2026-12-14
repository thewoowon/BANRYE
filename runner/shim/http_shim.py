"""BANRYE generic HTTP adapter shim (banrye.target-protocol/v1).

Trusted, repository-owned component. Runs in its own hardened container that shares only the
network namespace of the target container (which has no external network), so it can reach the
target over loopback and nothing else. It speaks JSON Lines on stdin/stdout with the engine and
translates protocol operations into HTTP requests described by a declarative mapping (argv[1]).

Standard library only. It never evaluates target output as code; responses are parsed as JSON
and passed back verbatim for the engine to validate against the domain contract.
"""
import http.client
import json
import sys
import time
import urllib.parse

PROTOCOL = "banrye.target-protocol/v1"
MAX_BODY = 1 << 20  # bytes accepted from the target per response


def fail(req_id, message):
    return {"id": req_id, "ok": False, "error": str(message)[:500]}


class Http:
    def __init__(self, mapping):
        base = urllib.parse.urlsplit(mapping["baseUrl"])
        if base.scheme != "http" or base.hostname not in ("127.0.0.1", "localhost"):
            raise ValueError("baseUrl must be http://127.0.0.1:<port> (loopback only)")
        self.host = base.hostname
        self.port = base.port or 80
        self.timeout = mapping.get("requestTimeoutMs", 10000) / 1000.0

    def call(self, route, values, body):
        method = route["method"].upper()
        if method not in ("GET", "POST", "PUT", "PATCH", "DELETE"):
            raise ValueError("unsupported method " + method)
        path = route["path"]
        for key, value in (values or {}).items():
            path = path.replace("{" + key + "}", urllib.parse.quote(str(value), safe=""))
        if "{" in path:
            raise ValueError("unresolved path parameter in " + path)
        payload = None if method == "GET" else json.dumps(body if body is not None else {}).encode("utf-8")
        conn = http.client.HTTPConnection(self.host, self.port, timeout=self.timeout)
        try:
            headers = {"Content-Type": "application/json"} if payload is not None else {}
            conn.request(method, path, body=payload, headers=headers)
            resp = conn.getresponse()
            data = resp.read(MAX_BODY + 1)
            if len(data) > MAX_BODY:
                raise ValueError("response body exceeds %d bytes" % MAX_BODY)
            if resp.status < 200 or resp.status >= 300:
                raise ValueError("HTTP %d from %s %s" % (resp.status, method, route["path"]))
            return json.loads(data.decode("utf-8")) if data else None
        finally:
            conn.close()


def wait_ready(http, mapping):
    route = mapping.get("readiness")
    if not route:
        return
    deadline = time.monotonic() + route.get("timeoutMs", 15000) / 1000.0
    last = "not attempted"
    while time.monotonic() < deadline:
        try:
            http.call(route, {}, None)
            return
        except Exception as exc:  # connection refused while the target starts
            last = exc
            time.sleep(0.05)
    raise TimeoutError("target not ready: %s" % last)


def main():
    mapping = json.loads(sys.argv[1])
    http = Http(mapping)
    ready = False
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            op = req.get("op")
            if not ready:
                wait_ready(http, mapping)
                ready = True
            if op == "hello":
                out = {"protocol": PROTOCOL, "domain": mapping.get("domain"), "contractVersion": mapping.get("contractVersion")}
            elif op == "reset":
                out = http.call(mapping["reset"], {}, {"initial": req.get("initial")})
            elif op == "observe":
                out = http.call(mapping["observe"], {}, None)
            elif op == "execute":
                action = req["action"]
                route = mapping["actions"].get(action.get("kind"))
                if route is None:
                    raise ValueError("unsupported action kind %r" % action.get("kind"))
                out = http.call(route, action.get("input"), action.get("input"))
            else:
                raise ValueError("unknown op %r" % op)
            response = {"id": req_id, "ok": True, "value": out}
        except Exception as exc:
            response = fail(req_id, exc)
        sys.stdout.write(json.dumps(response, separators=(",", ":")) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
