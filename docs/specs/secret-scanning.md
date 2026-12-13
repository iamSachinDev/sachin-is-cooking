# Secret scanning (gitleaks hook and CI)

Status: shipped
Slug: secret-scanning
Platforms touched: none (repo-level). Files expected: `.githooks/pre-commit`, `.github/workflows/ci.yml`, `AGENTS.md` and `docs/guide.md` (how to enable the hook), possibly a `.gitleaks.toml`. No `@sic/contracts` change.
Date: 13 Dec 2026

## Problem

Nothing in this repo stops a secret from being committed. There is no secret scan locally or in CI, and the repo is **public** on GitHub (checked 13 Dec 2026), so anything committed is published. Agents (Claude Code and Codex) and people will soon add registry and cluster credentials (both [TBC] today), so the gap grows. A baseline scan on 13 Dec 2026 with gitleaks 8.27.2 found no leaks in the 18 existing commits, so the history is clean now.

## Goal and non-goals

- Goal: a commit that contains a likely secret is blocked on the developer's machine, and a pull request or push to `main` that contains one fails CI. Adapted from `iamSachinDev/ai-forge`, which has a `.githooks/pre-commit` and a `gitleaks` CI job.
- Not doing: scanning dependencies for known vulnerabilities (ai-forge's osv-scanner); policy checks (Conftest, Opengrep); secret rotation or a secrets manager; rewriting history; branch protection or required status checks (a GitHub setting, listed under Later); changes to any platform.

## Behaviour

Assumptions, to be confirmed under Open questions:

- The hook scans staged changes only (`gitleaks git --staged --redact --no-banner .`), and **fails closed**: if gitleaks is not installed, the commit is refused with install instructions.
- CI gets a separate job named `gitleaks` in `.github/workflows/ci.yml` that scans the full history (`fetch-depth: 0`), so a secret removed in a later commit is still caught.
- CI runs gitleaks **without `-v`** and with `--redact`, because the repo is public and CI logs are public. Details are seen by re-running locally with `-v`.
- The hook is enabled per clone with `git config core.hooksPath .githooks`. Git does not do this on its own.
- The CI binary is a pinned release whose SHA-256 is checked before it runs (as in ai-forge), and the job has a read-only token.

Testable statements:

1. Given a staged file containing a synthetic fake secret, when `git commit` runs with the hook enabled, then the commit is refused, and the output does not print the secret (redacted).
2. Given staged changes with no secret, then the commit succeeds.
3. Given gitleaks is not on `PATH`, then the commit is refused and the message says how to install it.
4. Given a staged `.env` file (but not `.env.example`), then the commit is refused. Other staged file-type rules are [TBC] (see Open questions).
5. Given the current history, the CI `gitleaks` job passes. Given a commit with a synthetic fake secret on a test branch, the job fails and its log shows a count, not the secret.
6. `pnpm company:check`, `pnpm build`, `pnpm check-types` and `pnpm test` are unaffected.
7. `AGENTS.md` (or `docs/guide.md`) says how to enable the hook and what to do on a finding: stop, do not rewrite history, tell the maintainer.

Contract change: none.

## Open questions

- [TBC] ai-forge also blocks staged files by type (`*.pdf`, `*.csv`, `*.xlsx`, `*.db`, `*.pem`, `*.p12`, `client_secret*.json` and similar), because that repo handles financial data. Which of these apply here? Assumed: only `.env*` (except `.env.example`), `*.pem`, `*.p12`, `*.pfx` and `client_secret*.json`.
- [TBC] How does a clone enable the hook? Manual `git config core.hooksPath .githooks` (assumed, as in ai-forge), or a `prepare` script in the root `package.json` that sets it on `pnpm install`?
- [TBC] Fail closed when gitleaks is missing (assumed) or warn and allow? Failing closed protects a public repo but blocks teammates who have not installed it.
- [TBC] CI binary pinning: ai-forge pins gitleaks 8.30.1 with a SHA-256 of the release asset. Local gitleaks is 8.27.2. Which version should CI use, and its checksum must be verified against the release, not copied from ai-forge. Our existing actions in `ci.yml` use version tags (`@v4`), not commit SHAs. Match the repo's current style or pin SHAs?
- [TBC] Add `.github/rulesets` or require the `gitleaks` status check on `main`? That is a GitHub repository setting; out of scope unless you want it.
- [TBC] Where does a finding go, and who is "the maintainer"? Owners are [TBC] across the repo; assumed: you.

## Tasks

Approved by the user on 13 Dec 2026, with the open questions left as the assumptions above (manual hook enabling, fail closed, narrow file-type list, finding goes to you). Small and ordered; each one testable. No `@sic/contracts` change, so nothing touches `libraries/` and no platform rebuilds. The synthetic fake secret used in tests must be **built at run time** (for example by joining two string parts), never written as a literal, or gitleaks would flag the repo's own test file.

- [x] 1. **Choose the CI gitleaks version and verify its checksum.** Pick the version (assumed: the newer 8.30.1 that ai-forge uses, unless you prefer your local 8.27.2), download the Linux x64 release asset, compute its SHA-256 and compare it with the checksums file published in that GitHub release. Record the version and verified checksum for task 3; do not copy ai-forge's checksum without checking. Files: none changed (the result is used in task 3). Test: the computed SHA-256 equals the value in the release's published checksums file.
- [x] 2. **Pre-commit hook and its test.** Add `.githooks/pre-commit` (POSIX sh): refuse staged `.env*` (not `.env.example`), `*.pem`, `*.p12`, `*.pfx`, `client_secret*.json`; refuse when gitleaks is not on `PATH` with install help; otherwise run `gitleaks git --staged --redact --no-banner .`; fail closed; never print the secret. Add `tools/scripts/test-pre-commit.sh`, which builds a temporary git repo, points `core.hooksPath` at a copy of the hook, and checks statements 1 to 4. Files: `.githooks/pre-commit` (executable), `tools/scripts/test-pre-commit.sh`. Test: the script passes. It covers a runtime-built fake secret (blocked, not printed), a clean change (allowed), gitleaks hidden from `PATH` (blocked with install message), and a staged `.env` (blocked) next to `.env.example` (allowed). Write the test before the hook so it fails first.
- [x] 3. **CI `gitleaks` job.** Add a job named `gitleaks` to `.github/workflows/ci.yml` with `permissions: contents: read`, `fetch-depth: 0` and `persist-credentials: false`, installing the pinned release from task 1 with a SHA-256 check, then `gitleaks git --redact --no-banner .` (no `-v`). Keep the repo's existing action style (`@v4` tags) and leave the current `build` job unchanged. Files: `.github/workflows/ci.yml`. Test: the YAML parses; the install and scan commands, run in a clean temp directory against this repo's history, exit 0; the job name is `gitleaks`. The job itself can only be proven on GitHub (see task 5).
- [x] 4. **Docs.** Add a short "Secret scanning" section to `AGENTS.md`: install gitleaks (`brew install gitleaks`), enable with `git config core.hooksPath .githooks` once per clone, scan commands, and on a finding stop, do not rewrite history, tell the maintainer. Add the enable step to `docs/guide.md` (first 15 minutes) and a row to its "When something looks wrong" table. Do not edit `README.md` (use "update readme file" for that). Files: `AGENTS.md`, `docs/guide.md`. Test: `grep` finds the section and the `core.hooksPath` line in both files; `pnpm company:check` still passes.
- [ ] 5. **Verify, then prove it on GitHub.** Locally: run `tools/scripts/test-pre-commit.sh`, `gitleaks git --redact --no-banner .` (exit 0), `pnpm build`, `pnpm check-types`, `pnpm test`, `pnpm company:check`. Enabling the hook in this clone (`git config core.hooksPath .githooks`) is a one-time step for **you** to approve, since it affects every later commit. Proving the CI job needs a pushed branch: a clean run, and a run with a runtime-built fake secret on a throwaway branch that must fail with no secret in the log. Pushing that branch needs your explicit go-ahead; until it is done, the CI job is reported as **unverified**. Files: none changed. Test: all commands exit 0, and the two CI runs behave as described.

Order matters: 1 gives task 3 its version and checksum; 2 and 3 are otherwise independent; 4 describes what 2 and 3 built; 5 last. No task changes any platform, route or contract.

## Later

- Required status checks and branch protection on `main` (repository setting).
- Dependency vulnerability scanning (osv-scanner) and a policy job.
- Pin third-party actions to commit SHAs across all workflows, with Dependabot keeping them current.
- A `.gitleaks.toml` allowlist for known-safe fixtures if false positives appear.
- Shipped in `947764b` on 13 Dec 2026 with these still open:
  - Task 5 remainder: enable the hook in the maintainer's clone (`git config core.hooksPath .githooks`), and prove the CI failure path on a throwaway branch with a runtime-built fake secret (the `gitleaks` job passed on `947764b`; the failing case was never run on GitHub).
  - Review advisory 1: `.githooks/pre-commit` can fail open if `git diff` itself errors (no pipefail in POSIX sh), contradicting its "fails closed" comment. Capture the `git diff` output and check its exit status first.
  - Review advisory 4: `tools/scripts/test-pre-commit.sh` tests only `.env` and `.env.example`; add cases for `*.pem`, `*.p12`, `*.pfx`, `client_secret*.json`, uppercase names, subdirectories, renames and staged deletions.
  - Review advisory 5: say in `AGENTS.md` and `docs/guide.md` that `git commit -n` skips the hook and CI is the backstop; consider required status checks on `main`.
  - Review advisories 2, 3 and 7 (trailing-space file names, hyphenated `client-secret.json`, the hand-listed tool shim in test 3): low priority.

## Verification

- Local: stage a synthetic fake secret in a scratch clone or temp branch and confirm statement 1 (blocked, redacted); stage a clean change and confirm statement 2; run with gitleaks hidden from `PATH` and confirm statement 3.
- `gitleaks git --redact --no-banner .` exits 0 on the current history.
- CI: push a branch and confirm the `gitleaks` job passes; push a synthetic fake secret on a throwaway branch and confirm it fails with no secret in the log. Neither has been run on GitHub yet.
- `pnpm company:check`, `pnpm build`, `pnpm check-types` and `pnpm test` still pass.
