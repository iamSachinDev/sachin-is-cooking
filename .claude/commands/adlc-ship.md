---
description: ADLC stage 6 (Ship) - prepare the commit, and push only when the user says so
argument-hint: <spec slug>
---

ADLC stage: **Ship**. Read `docs/adlc.md` and `docs/specs/$ARGUMENTS.md`. Continue only if Verify passed and Review has no blocking finding.

1. Use the `git-workflow-and-versioning` skill. Show `git status` and propose a commit message (and a split into atomic commits if the change mixes concerns). Never stage `.claude/settings.local.json`, `.env*` or other secrets.
2. If the change touches a deploy workflow, Dockerfile or `infra/k8s`, state what deploys on merge and what the rollback is. Registry, cluster and owners that are unconfirmed stay [TBC].
3. Commit and push only after the user says "commit" and "push". Approval for one does not carry over to the other or to later changes.
4. After the push, set the spec status to `shipped` and report the commit hash.

Gate: **the user's explicit commit and push instruction**.
