# ADR-0015 — Isolated container runner for approved targets (M3)

- Status: accepted · Date: 2026-12-14 · Implements handoff docs/05 "M3 before real SUT execution"; extends ADR-0001, ADR-0005

## Context
M0–M2 executed only repository-owned fixtures in process. A product has to verify systems it does not own:
services written in any language and reached over an API. That code is untrusted. The handoff requires the
following before such code runs:
- explicit target approval;
- a disposable workspace;
- non-root execution with a read-only source;
- no Docker socket, no privileges, no credentials, no home or SSH mounts;
- no inherited environment and default-deny networking;
- resource, time and output limits, with cleanup;
- refusal when isolation cannot be enforced.

It also states the limit plainly: "Container isolation reduces risk; it does not certify hostile code as safe."

## Decision

### 1. Target manifest
A target is described by a manifest `banrye.target/v1`. It contains:
- id, variant, domain, contractVersion;
- a build context directory and Dockerfile;
- an optional argv command;
- a declarative HTTP mapping;
- resource limits.

The schema is strict. Unknown fields are rejected: mounts, env, privileged, networks, capabilities, devices,
extra headers. A manifest therefore cannot widen the runner's isolation. The adapter `baseUrl` must be
`http://127.0.0.1:<port>`.

### 2. Approval
`banrye target approve --manifest <path> --by <name>` writes `<manifest>.approval.json`
(`banrye.target-approval/v1`). The record states who approved and what. It binds to the source hash:
`canonicalHash({manifest, files})` over every file in the build context.

The engine checks the approval twice:
- at resolution;
- again when an adapter is created, so a change after resolution is caught.

If any byte changed, execution is refused. Re-approval keeps the old record (`--supersede`). Approval is the
owner's decision. Tests approve disposable copies and label the approver as such.

### 3. Builds
Build steps are untrusted execution too, and are covered by the approval. Builds:
- run on a disposable copy of the context;
- use `docker build --network none --pull=false`;
- never pull: base images must already be present locally, which is an owner action.

Image tags carry the source hash, so a changed source always rebuilds.

### 4. Pod
Each pod is two containers, both created by the engine only, with fixed flags:
- `--read-only`;
- `--tmpfs /tmp:rw,noexec,nosuid`;
- `--user 65534:65534`;
- `--cap-drop ALL`;
- `--security-opt no-new-privileges`;
- `--pids-limit`, `--memory` = `--memory-swap`, `--cpus`;
- `--ipc none`;
- a `banrye.managed=<process token>` label.

None of the following are ever set: `-e`, `--env-file`, `-v`, `--mount`, `--privileged`, `--cap-add`,
`--device`, `-p`, `--pid`, `--userns`.

The two containers are:
- **Target**: `--network none`. It has loopback only and no egress.
- **Adapter shim**: a trusted, repository-owned Python program using only the standard library
  (`runner/shim`). It runs with `--network container:<target>`, so it can reach the target's loopback and
  nothing else. The engine talks to it as JSON Lines over the stdio of `docker run -i`, using
  `banrye.target-protocol/v1` (`docs/target-protocol.md`).

The docker CLI itself is spawned with an environment allowlist: PATH, HOME, and the DOCKER_* connection
variables.

### 5. Lifecycle
There is one pod per adapter, reset per session. The harness's fresh-state guard checks every reset against
the domain's initial state.

A pod is torn down, and the next session starts a new one, in any of these cases:
- a protocol failure;
- a request timeout (`requestTimeoutMs`, plus 2 s for the engine);
- an output line over `maxLineBytes`;
- malformed output;
- an aborted session;
- a step still in flight at close.

All containers are also removed in these places:
- `dispose()` after verify, finding, replay and audit;
- a process exit hook keyed on the label.

### 6. Refusal
`verify` calls the target's preflight before creating a run directory. If the docker daemon is unreachable,
the run fails with a ConfigError and nothing is executed. There is no in-process fallback for container
targets.

### 7. Evidence and refs
- Refs are `container:<package-root-relative manifest path>`.
- Evidence records `target.execution: "container-isolated"`.
- The content hash covers the manifest, the build context and the shim sources.
- Replay re-resolves the ref, re-checks the approval and compares the content hash.

## Verification
- `tests/integration/container-runner.test.ts` runs against a real daemon. It skips, with a printed reason,
  when docker or the pinned base image is unavailable. It covers:
  - end-to-end correct and defective targets, with replay;
  - unapproved targets, changed sources and changed manifests;
  - inspection of every container's HostConfig;
  - probes inside the target: uid, egress, host, DNS, docker.sock, writable root, home, a host environment
    canary;
  - a misbehaving target that hangs, floods and returns non-JSON, plus an oversized observation;
  - in-flight steps at close, and aborted sessions;
  - channel timeout, non-JSON output and line bound;
  - an unreachable daemon.
- `tests/unit/runner-docker.test.ts` checks the flags statically, so the check also holds without docker.
- `tests/architecture` restricts process spawning to `src/runner/{docker,protocol}.ts`. It allows only the
  `docker` binary, never a shell, and always with `env: dockerEnv()`.
- Mutants M62–M75 cover the runner.

## Limits (stated, not solved)
- **Kernel boundary.** Docker shares the host kernel on Linux. On macOS and Windows, Docker Desktop adds a VM
  boundary. Neither is certified containment for hostile code. A kernel or runtime escape is out of scope.
- **Daemon access.** The engine needs access to the docker daemon, which is root-equivalent on the host. The
  target never gets that access. Rootless Docker or Podman would reduce this; it is not required yet.
- **No service networks.** A target that needs a database must ship it inside its image for now. The handoff
  calls this an "explicit isolated service network only when necessary"; it is not implemented.
- **Writable paths.** Only `/tmp` (tmpfs, noexec) is writable. Targets that write elsewhere fail to start.
- **Adapters.** Only one adapter kind exists: declarative HTTP/JSON. Path parameters are substituted from the
  action input; bodies are the action input as JSON.
- **Timeouts.** They bound how long the engine waits. A step the target never finishes is handled by tearing
  down the pod.
- **Approval scope.** Approval covers the build context, not the locally present base image. The image is
  pinned by digest in the Dockerfile; that pin is part of the approved content.
