---
description: ADLC stage 3 (Build) - implement the planned tasks test-first
argument-hint: <spec slug>
---

ADLC stage: **Build**. Read `docs/adlc.md` and `docs/specs/$ARGUMENTS.md`. Continue only if its tasks are approved; otherwise stop and say so.

1. Use the `test-driven-development` skill: for each task in order, write a failing test, make it pass, then tick the task in the spec.
2. Follow `AGENTS.md`: pnpm only, `catalog:` for shared dependencies, `.js` extension on relative imports, platforms never import each other.
3. Stay inside the spec. Anything new goes under "Later" in the spec, not into the code.
4. Run the focused test as you go. Do not commit or push.

Stop after the last task. Report what was built, anything deferred, and the gate: **each task had a failing test first and now passes**. Next stage: `/adlc-verify`.
