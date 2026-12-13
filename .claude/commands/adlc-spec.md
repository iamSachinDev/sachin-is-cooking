---
description: ADLC stage 1 (Define) - write a spec before any code
argument-hint: <idea in a sentence>
---

ADLC stage: **Define**. Read `docs/adlc.md` first. The idea: $ARGUMENTS

1. Use the `spec-driven-development` skill. If the idea is vague, ask the user the few questions that change the spec; otherwise proceed with stated assumptions.
2. Copy `docs/specs/TEMPLATE.md` to `docs/specs/<slug>.md` (short kebab-case slug) and fill in problem, goal and non-goals, behaviour, open questions and verification. Leave Tasks empty.
3. Name the platforms touched and any `@sic/contracts` change. Mark anything unconfirmed as [TBC].
4. Write no code and change no other file.

Stop. Report the spec path, the open questions and the gate: **the user approves the spec**. Next stage: `/adlc-plan <slug>`.
