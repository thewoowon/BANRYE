# Execution security

Version: 0.1.0 · Original handoff section numbers retained.

## 10. Execution security (non-negotiable)

M0/M1 execute only repository-owned, reviewed synthetic fixture code in process. This is NOT a security sandbox. No arbitrary user repository import, dynamic generated-code evaluation, shell commands derived from LLM outputs, or real service network access.

M3 before real SUT execution: explicit user target approval and isolated disposable workspace. Use non-root container/VM where available, read-only source mount or disposable copy, isolated writable scratch/output, no host Docker socket, no privileged container, no production credentials, no home-directory or SSH mounts, no implicit environment inheritance, default-deny outbound network, explicit isolated service network only when necessary. Enforce process/resource/time limits, filesystem restrictions, output bounds and cleanup. Build/dependency install is also untrusted execution; require approval and controlled sources/cache. Refuse execution when isolation prerequisites cannot be enforced. Container isolation reduces risk; it does not certify hostile code as safe.

Real Pointo: only synthetic/test data and isolated project copy/test database. Verify environment configuration, endpoint allowlist and reset behavior before running. Never point destructive or load-generating tests at production, even if a URL is technically reachable. Do not commit secrets, logs containing sensitive data, or original customer fixtures. Model providers later require explicit allowlist, disclosure, opt-in and context minimization. Local-first does not automatically mean air-gapped.
