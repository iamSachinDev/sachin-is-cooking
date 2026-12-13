# Secret scanning (gitleaks hook and CI)

Status: draft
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

Filled in by `/adlc-plan`. Small and ordered; each one testable.

- [ ] 1. (to be planned)

## Later

- Required status checks and branch protection on `main` (repository setting).
- Dependency vulnerability scanning (osv-scanner) and a policy job.
- Pin third-party actions to commit SHAs across all workflows, with Dependabot keeping them current.
- A `.gitleaks.toml` allowlist for known-safe fixtures if false positives appear.

## Verification

- Local: stage a synthetic fake secret in a scratch clone or temp branch and confirm statement 1 (blocked, redacted); stage a clean change and confirm statement 2; run with gitleaks hidden from `PATH` and confirm statement 3.
- `gitleaks git --redact --no-banner .` exits 0 on the current history.
- CI: push a branch and confirm the `gitleaks` job passes; push a synthetic fake secret on a throwaway branch and confirm it fails with no secret in the log. Neither has been run on GitHub yet.
- `pnpm company:check`, `pnpm build`, `pnpm check-types` and `pnpm test` still pass.
