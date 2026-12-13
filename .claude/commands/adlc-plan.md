---
description: ADLC stage 2 (Plan) - break an approved spec into small tasks
argument-hint: <spec slug>
---

ADLC stage: **Plan**. Read `docs/adlc.md` and `docs/specs/$ARGUMENTS.md`. Continue only if its status is `approved`; otherwise stop and say so.

1. Use `spec-driven-development` and, for any new or changed route or contract, `api-and-interface-design`.
2. Fill the spec's Tasks section: small, ordered, each testable on its own. Put any `@sic/contracts` change first, since it rebuilds every platform that uses it.
3. For each task note the files or workspaces it touches and the test that will prove it.
4. Update the spec status to `planned`. Write no code and change no other file.

Stop. Report the task list and the gate: **the user approves the tasks**. Next stage: `/adlc-build $ARGUMENTS`.
