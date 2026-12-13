---
description: ADLC stage 4 (Verify) - run build, type-check and tests and report honestly
---

ADLC stage: **Verify**. Read `docs/adlc.md`.

1. Run, in order: `pnpm install`, `pnpm build`, `pnpm check-types`, `pnpm test`.
2. Also run any check the spec's Verification section lists (for example `curl localhost:3000/health`). If something cannot run here (for example no Docker daemon or kubectl), say it was not run; do not call it passing.
3. Report each command with its real result. If something fails, quote the output and fix only what the spec covers, then run again. Do not weaken or skip a test to get green.
4. Change no scope and do not commit or push.

Stop. Gate: **all four commands pass and anything not run is listed**. Next stage: `/adlc-review`.
