# Phase: pr  (terminal)

**Goal:** one PR per changed repo, against that repo's default branch. Then the task completes.
**Writes:** PRs, recorded with `wf pr add` · **Gate after:** none (the engine completes the task)

1. **Branch sync**: for each repo in `wf config` `repos` (submodules first),
   `git -C <path> fetch <remote>`. If the branch is behind `<remote>/<default_branch>`,
   `git -C <path> merge <remote>/<default_branch> --no-edit`. Do not rebase.
   On conflict: list the files, `wf block --reason "merge conflict in <repo>: <files>"`, stop.
2. Run `wf done pr` once early. Its `reason` says exactly what is missing: sync, doc gate, or PRs.
3. **Create PRs** (submodules first, so superproject pointers reference pushed branches):
   for each repo with commits ahead of its default branch, invoke
   `w-pr <task> --repo <path> --target <default_branch>`. It pushes the branch, builds the
   title and body from plan.md + impact.md, and adds the card's `notes` (skipped checks,
   known gaps, minor findings) under **Notes / Known gaps**. Then record it:
   `wf pr add --repo <path> --url <url>`.
4. `wf done pr`. The engine re-checks sync, the doc gate and that every changed repo has a PR,
   then completes the task. If `state_root` is tracked, it commits the task record and
   pushes it fast-forward to the PR branch. Never force-push.
5. Print the PR URLs from the `done` card and stop. `state.yaml` is final.
