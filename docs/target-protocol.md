# Container targets: manifest, approval, protocol (ADR-0015)

## 1. Writing a target manifest
A target is any service that implements the domain contract (`docs/rewards-domain.md`) over HTTP/JSON. Put a
`banrye.target/v1` manifest next to (not inside) its build context:

```json
{
  "schemaVersion": "banrye.target/v1",
  "id": "rewards-http",
  "variant": "correct",
  "description": "Rewards service over HTTP (example)",
  "domain": "rewards",
  "contractVersion": "2",
  "source": { "dir": "service", "dockerfile": "Dockerfile" },
  "command": ["python", "-u", "/app/server.py"],
  "adapter": {
    "kind": "http",
    "baseUrl": "http://127.0.0.1:8080",
    "readiness": { "method": "GET", "path": "/__test/health", "timeoutMs": 15000 },
    "reset":     { "method": "POST", "path": "/__test/reset" },
    "observe":   { "method": "GET", "path": "/__test/state" },
    "actions": {
      "earn":       { "method": "POST", "path": "/earn" },
      "redeem":     { "method": "POST", "path": "/redeem" },
      "cancelEarn": { "method": "POST", "path": "/cancel-earn" },
      "query":      { "method": "GET",  "path": "/accounts/{storeId}/{accountId}" }
    },
    "requestTimeoutMs": 5000
  },
  "limits": { "memoryMb": 128, "cpus": 1, "pids": 32, "tmpfsMb": 8, "maxLineBytes": 1048576 }
}
```

Requirements for the target:
- **Listening.** It listens on the loopback address in `baseUrl`. It has no other network, so it has no
  egress and no external dependencies.
- **Filesystem.** It runs as uid 65534 with a read-only root filesystem. Only `/tmp` is writable (tmpfs,
  noexec).
- **Base image.** The Dockerfile `FROM` must name an image that is already present locally, preferably
  pinned by digest. Builds run with `--network none --pull=false`, so dependencies must be vendored into the
  build context.
- **Test hooks.** These are needed for verification only and must exist only in test builds:
  - `reset` receives `{"initial": <domain initial state>}` and must restore exactly that state;
  - `observe` returns the full state the domain contract defines (`docs/rewards-domain.md`);
  - `readiness` answers 2xx once the service is ready.
- **Actions.** Each action is sent to its route.
  - The body is the action input as JSON; GET requests have no body.
  - `{name}` in a path is replaced by the URL-encoded input field.
  - The JSON response body is the action result. The engine validates it against the domain contract.

Example targets:
- `examples/rewards-http/` (correct and `duplicate-credit` variants);
- `tests/containers/misbehaving/` (tests only).

## 2. Approving and running
Approval is the owner's decision: it permits this exact content to be built and executed.

```
banrye inspect --target container:examples/rewards-http/banrye-target.json      # metadata only, nothing runs
banrye target approve --manifest examples/rewards-http/banrye-target.json --by "<your name>"
banrye verify --target container:examples/rewards-http/banrye-target.json --spec fixtures/rewards/spec.json
banrye replay --finding <run>/findings/<id>.json
```

How approval works:
- It writes `<manifest>.approval.json`, bound to the hash of the manifest and every file in the build
  context.
- Any change requires a new approval: `--supersede` keeps the old record.
- `verify` and `replay` refuse an unapproved or changed target.
- `verify` refuses to start if the docker daemon is unreachable. It never falls back to in-process
  execution.

## 3. `banrye.target-protocol/v1` (engine ↔ adapter shim)
The protocol is JSON Lines over the shim's stdin and stdout, one request in flight at a time.

Requests are `{"id": <int>, "op": <op>, ...}`:

| op | fields | value on success |
|---|---|---|
| `hello` | — | `{"protocol": "banrye.target-protocol/v1", "domain", "contractVersion"}` |
| `reset` | `initial` | reset route response |
| `observe` | — | observe route response (domain state) |
| `execute` | `action: {kind, input}` | action route response (domain result) |

Responses are either `{"id", "ok": true, "value"}` or `{"id", "ok": false, "error": "<message>"}`.

The shim:
- waits for readiness before its first response;
- bounds target response bodies to 1 MiB;
- treats non-2xx and non-JSON responses as errors.

The engine bounds every line (`maxLineBytes`) and every request (`requestTimeoutMs` + 2 s). It treats these
as channel failures, which tear down the pod:
- a timeout;
- an oversized line;
- malformed output;
- an unexpected id;
- the process exiting.

An `ok: false` response is a target error for that step; the harness records it as `target_error`.
