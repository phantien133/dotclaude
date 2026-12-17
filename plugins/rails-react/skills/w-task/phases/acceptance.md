# Phase: acceptance  (runs unless verify.acceptance and verify.visual are both false)

**Goal:** prove the delivered change is the thing that was asked for.
**Writes:** `acceptance.md`, `acceptance.json` (+ `open-issues.md` when the loop is exhausted) · **Gate after:** confirm, or a c/p/f choice

The engine counts iterations (`loop.acceptance_iteration` on the card; bound
`verify.max_loops`). Write the iteration you are running into `acceptance.json`.

1. Invoke `w-acceptance-verify <task> --iteration <N>`. It builds the requirement matrix
   from intake/questions/plan/design, fans out adversarial verifiers, and runs the visual
   comparison. The visual step leases the browser (`wf lock acquire browser`). It writes
   `acceptance.md` and `acceptance.json`:
   ```json
   {
     "iteration": 1,
     "requirements": [{ "id": "R1", "text": "...", "status": "met | partial | unmet | not_verifiable", "evidence": "file:line / test / screenshot" }],
     "findings": [{ "id": "F1", "severity": "blocker | major | minor", "title": "...", "status": "open | fixed | wontfix", "requirement": "R1" }],
     "visual": { "verdict": "PASS | FAIL | NOT_RUN", "reason": "" }
   }
   ```
2. `wf done acceptance`:
   - **ok** → show the message, stop.
   - **retry** (blockers/majors open, iterations left): for each finding, in severity order,
     make the smallest change that closes it (a wrong asset is fixed with the real asset,
     never by loosening the check). Re-run the tests (must be GREEN) and commit one fix per
     finding: `fix(<scope>): <title> [<id>]`. Re-run the docs helpers for anything that changed and commit
     `docs(<module>): sync after <id>`, then `w-codegraph sync`. Run verification again with the next
     iteration number and `wf done acceptance`.
   - **retry: write open-issues.md** → write a one-screen account: what is still wrong, what
     was tried, why it did not close, what would unblock it. Then `wf done acceptance` again.
   - **choose** → show the c/p/f choices and stop.
