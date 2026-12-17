# Phase: plan

**Goal:** an approved plan. No code is written before this gate and the impact gate.
**Writes:** `plan.md` · **Gate after:** confirm

1. Read the answered `questions.md`. If answers are missing, ask in chat, record them in
   `questions.md § Answers`, and continue.
2. Spawn the `planner` agent with: `intake.md`, `context.md` § Relevant Files + § Patterns
   Observed, the answered `questions.md`, and `figma-spec.md` / `figma-snapshot.md` when
   present. Instruction: sections **Feature scope · Implementation approach per layer ·
   UI Changes (routes + main selectors, when UI) · Acceptance criteria · Out of scope ·
   Dependencies · Risks**. With design data, enumerate the concrete screens, components
   and states it shows.
3. If `context.md` holds a re-plan note (`open-issues.md` exists), address every open
   issue explicitly in the plan.
4. Write `plan.md`. `wf done plan`.
