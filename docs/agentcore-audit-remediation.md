# AgentCore audit remediation

Reviewed base commit `be79807`. The audit covered the engine, TypeScript workspaces, Express example and GitHub Actions workflow.

| Area | Change and verification |
| --- | --- |
| CI/CD | The workflow installs the locked root dependencies, builds types before assistant and MCP, type-checks all three packages, runs their tests and audits dependencies. A clean staged checkout passed each command on Node 24.22.3. |
| Testing | All 137 Python tests passed on Python 3.13.15. Regression cases cover interrupted writes, corrupt-checkpoint logging and retention without a protected path. All four workspace tests and five Express tests passed. The workspace tests now use Node's built-in runner. |
| Clean code | The contributor guide lists the workspace checks and removes a stale test path. The observed-command subprocess and SQLite migration-test connections now close explicitly. |
| Scalability | Retention skips metadata reads and sorting while the directory is within capacity. During pruning, another worker can remove a candidate before its metadata is read or before unlinking it. Both cases are handled. |
| DevOps | Each save writes a temporary file in the checkpoint directory and closes it before atomic replacement. A serialization failure preserves the prior checkpoint. This protects readers from partial writes. Concurrent updates to the same task still use last-writer-wins semantics. |
| Monitoring | Missing checkpoints remain quiet. Unreadable or invalid manifests produce a warning with their path and exception class. Unexpected retention cleanup errors also produce warnings. |
| Security | Root npm audit went from 12 findings to zero, including zero with development dependencies omitted. The separately locked Express example went from four findings to zero. Its patched tar dependency and native build tooling require Node 22.9 or newer. CI uses Node 24. |
| Performance | At the default capacity of 100 manifests, the median local retention call fell from 4.271 ms to 0.043 ms. Each measurement used five batches of 30 calls against 100 existing files in a temporary directory, with one manifest protected. This measures retention overhead only. |

The Python run emitted one Starlette deprecation warning about the HTTP client used by FastAPI TestClient. Dependency audit counts reflect the advisory database at verification time.
