---
description: ADLC stage 5 (Review) - independent review of the change for quality and security
argument-hint: [spec slug]
---

ADLC stage: **Review**. Read `docs/adlc.md`. Spec (if given): $ARGUMENTS

1. Review the working-tree diff (`git diff` and untracked files). Prefer a fresh subagent, or have the other agent do it: the agent that wrote the code does not sign off its own review.
2. Use `code-review-and-quality` for correctness, design, tests and readability, and `security-and-hardening` for input handling, secrets, dependencies and container or Kubernetes settings. Check the diff against the spec and against `AGENTS.md` rules (platform boundaries, contracts, catalog versions).
3. List findings as blocking or advisory, each with file and line and a concrete failing case. Do not report style nits as blocking. Do not edit code in this stage.

Stop. Gate: **no open blocking finding**. If there are any, go back to `/adlc-build`. Next stage: `/adlc-ship`.
