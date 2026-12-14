# Phase: commit

**Goal:** the implementation committed on a feature branch.
**Writes:** git commits · **Gate after:** auto (the engine checks the tree)

1. Not on a feature branch in a repo you changed? Create one: `git switch -c feat/<task>`
   (per repo, with `git -C <repo>`, for submodules). Never commit to the default branch.
2. Stage only the files from `impact.md § Affected Files` plus the tests. Never `git add -A`:
   ```bash
   git add <files>
   git commit -m "feat(<scope>): <one-line summary from plan.md>"
   ```
   Submodules first, then the superproject (which records the new submodule pointers).
3. `w-codegraph sync` when the graph is in use.
4. `wf done commit`. The engine rejects uncommitted files outside the task folder, and
   commits sitting on a default branch.
