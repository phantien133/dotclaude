# Phase: tdd

**Goal:** RED → GREEN → refactor, reviewed. The engine runs the checks itself.
**Writes:** tests + implementation, `tests.md`, `verify.md` · **Gate after:** confirm (review verify.md + diff)

1. With `flags.codegraph` ready: `codegraph affected <impact.md affected files> --quiet`.
   Extend the test files it returns. Never shadow them with new stubs.
2. `w-test-stubs <task>`: layer-appropriate failing skeletons (respects `project.test_layers`).
3. Spawn `tdd-guide`: enrich the assertions (edge cases, mocks, integration) without
   rewriting the boilerplate.
4. Run the tests and confirm RED. `w-checkpoint RED <task>`.
5. Implement with the `tdd-workflow` skill (plan.md + tests.md as context) until GREEN.
   Run the full suite once at the end. `w-checkpoint GREEN <task>`.
6. **Code review, routed by language**: group `impact.md` § Affected Files by language
   and spawn the matching reviewer per group (`typescript-reviewer`, `flutter-reviewer`,
   `python-reviewer`, `go-reviewer`, `rust-reviewer`, `java-reviewer`, `kotlin-reviewer`,
   `swift-reviewer`, `csharp-reviewer`, `cpp-reviewer`, `database-reviewer` for SQL/
   migrations; `code-reviewer` when the specific one is not installed). Fix CRITICAL/HIGH,
   re-run tests. Record MEDIUM items in `tests.md § Code Review Notes`. Route build errors
   to the matching `*-build-resolver` (fallback `build-error-resolver`).
7. Write `tests.md` (test files, coverage plan, RED→GREEN record) and `verify.md`
   (table: typecheck / lint / tests / code review, with the reviewer agents used).
8. `wf done tdd`. The engine runs `typecheck_command`, `lint_command` and `test_command`.
   On `retry`, fix what the output shows and run `wf done tdd` again. A claimed GREEN that
   the engine cannot reproduce is not GREEN.
