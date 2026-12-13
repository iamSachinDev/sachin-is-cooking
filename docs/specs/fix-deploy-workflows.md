# Fix the deploy workflows that fail on every push

Status: shipped (9cd0405)
Slug: fix-deploy-workflows
Platforms touched: gym, vacation, diet (their deploy workflows only: `.github/workflows/deploy-gym.yml`, `deploy-vacation.yml`, `deploy-diet.yml`). No platform code and no `@sic/contracts` change.
Date: 13 Dec 2026

## Problem

All three deploy workflows fail on every push to `main`, and have since the first run on 13 Dec 2026 (25 of 25 recorded runs for gym failed; the first was commit `deb4b89`). Each failed run has no jobs, is named after its file path instead of "Deploy gym", and GitHub says only: "This run likely failed because of a workflow file issue." That points to GitHub rejecting the workflow files, so they also ignore their `paths:` filters and run on every push, including documentation-only commits. The result is three red failures on every commit, which hides real failures and trains everyone to ignore CI. The `CI` workflow is unaffected and passes.

What is known (checked 13 Dec 2026):
- GitHub lists the three deploy workflows as `active`, with the file path as their name, whereas `CI` shows its real name. So GitHub did not parse a `name:` from them.
- The three files share the same shape: `on: push` with `paths`, `workflow_dispatch` with a `choice` input, and a job with `environment: ${{ inputs.environment || 'staging' }}`.
- The repository has no GitHub environments (`staging` and `production` are not defined).
- `gh` shows no error detail. The exact error message is shown on the run page in the GitHub web UI.
- No workflow linter (actionlint, yamllint) is installed here, and Ruby 2.6's YAML parser could not load the file as a check.

## Goal and non-goals

- Goal: each deploy workflow is accepted by GitHub, runs only when its paths change (or when started by hand), and succeeds with its current placeholder steps. A push that touches no platform triggers no deploy run.
- Not doing: a real registry push or cluster deploy (registry and cluster are [TBC]); changing the Dockerfile, Kubernetes manifests or any platform code; adding approvals or protection rules; changing the `CI` workflow; secret scanning (already shipped).

## Behaviour

Assumptions, to be confirmed under Open questions:

- The fix changes only the three deploy workflow files (and, if needed, creates GitHub environments as a repository setting).
- The placeholder steps stay placeholders: gym builds its Docker image and echoes the push step; vacation and diet install, build and echo the deploy step.

Testable statements:

1. Each deploy workflow passes a workflow linter (actionlint, pinned release) with no errors.
2. After the fix, a push to `main` that changes only `docs/` triggers no deploy workflow run.
3. A push that changes `platforms/gym/**` triggers "Deploy gym" under its real name, with a named `deploy` job, and the run succeeds. The same holds for vacation and diet with their paths.
4. Manually starting a workflow (`workflow_dispatch`) with `staging` or `production` runs it with that value and succeeds.
5. The `CI` workflow is unchanged and still passes.
6. No step pushes an image or touches a cluster; the placeholder messages still say registry and cluster are [TBC].

Contract change: none.

## Open questions

- [x] Root cause found (13 Dec 2026, task 1): actionlint 1.7.12 (SHA-256 `aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f`, matched against the release's `actionlint_1.7.12_checksums.txt`) reports `could not parse as YAML: mapping values are not allowed in this context` on all three deploy files and no error on `ci.yml`. The unquoted `run: echo "... ${{ inputs.environment || 'staging' }}: ..."` value contains a colon followed by a space after the expression, so YAML reads a nested mapping and rejects the file. It is not the `environment:` expression and not the missing environments, so task 4 is not needed. Gym line 35, vacation line 41, diet line 41. Fix: write those `run:` values as block scalars (`run: |`). Earlier notes below are kept as history.
- [TBC] (superseded) What is the root cause? Not yet known; finding it is the first thing to do. The error text is on the run page in the web UI (for example `https://github.com/iamSachinDev/sachin-is-cooking/actions/runs/49145004102`), or a linter may name it. Candidates to check, not conclusions: the `environment: ${{ inputs.environment || 'staging' }}` expression (identical in all three files; the context-availability table I found was cut off before the `environment` row, so I could not confirm that `inputs` is allowed there); missing `staging` and `production` environments; something else in the shared structure.
- [TBC] How to lint? Run a pinned actionlint release with a verified checksum (as done for gitleaks), install it with Homebrew, or paste the web UI error? Assumed: a pinned release in a scratch directory, nothing added to the repo.
- [TBC] Should the deploy workflows run on every matching push while deploy is only a placeholder, or be `workflow_dispatch` only until the registry and cluster are real? Assumed: keep the current push triggers.
- [TBC] Create the GitHub environments `staging` and `production`? That is a repository setting (and may need approval rules later). Assumed: only if the diagnosis shows they are required.
- [TBC] Should the actionlint check be added to CI so this cannot recur? Assumed: not in this spec; listed under Later.

## Tasks

Approved by the user on 13 Dec 2026, with the open questions left as the assumptions above (pinned actionlint from a scratch directory, keep the push triggers, create environments only if the diagnosis needs them, no CI lint step yet). Small and ordered; each one testable. No `@sic/contracts` change and no platform code changes. Everything is under `.github/workflows/` unless stated. The workflow fix can only be fully proven by pushing, so statements 2 to 4 are checked after the push at `/adlc-ship`, and until then they are reported as **unverified**.

- [x] 1. **Diagnose the root cause.** Download a pinned actionlint release into the session scratch directory, verify its SHA-256 against the release's published checksums file (do not copy a checksum from anywhere else), and run it on `ci.yml`, `deploy-gym.yml`, `deploy-vacation.yml` and `deploy-diet.yml`. Record the error it names, or, if it names none, ask the user for the error text from the run page in the GitHub web UI. Decide from the evidence whether the cause is the `environment:` expression, missing environments, or something else, and write it into this spec under Open questions. Files changed: this spec only. Test (the red): actionlint reports at least one error on the deploy files and none on `ci.yml`. If it reports nothing on the deploy files, the diagnosis is not finished and the build stops there and asks the user.
- [x] 2. **Fix gym's workflow.** Change `deploy-gym.yml` to remove the cause found in task 1, keeping its path filters, `workflow_dispatch` inputs, Docker build step and placeholder push step, and the "[TBC]" wording. Files: `deploy-gym.yml`. Test: actionlint exits 0 on it (it exited non-zero before the change); the diff touches only the fix; the placeholder text still says registry and cluster are [TBC].
- [x] 3. **Apply the same fix to vacation and diet.** Files: `deploy-vacation.yml`, `deploy-diet.yml`. Test: actionlint exits 0 on both and on `ci.yml`; `diff` between each file and its gym counterpart shows only the expected platform differences (name, paths, steps).
- [x] 4. (not needed: the cause was a YAML syntax error, not missing environments; nothing was created) **Create the GitHub environments, only if task 1 shows they are required.** `staging` and `production`, with no approval rules. This is a repository setting made with `gh api`, so it needs the user's explicit go-ahead at that moment; skip the task and mark it "not needed" if the diagnosis does not require it. Files: none (GitHub setting). Test: `gh api repos/iamSachinDev/sachin-is-cooking/environments` lists both names.
- [x] 5. **Local verification.** Run actionlint on all four workflow files (exit 0), then `pnpm build`, `pnpm check-types`, `pnpm test` and `pnpm company:check`. Files: none. Test: all exit 0. Statements 2 to 4 (a docs-only push triggers no deploy run; a push touching `platforms/gym/**`, then vacation and diet, runs and succeeds; manual `workflow_dispatch` with `staging` and `production` succeeds) are confirmed only after the push, by `gh run list`; manual dispatches need the user's go-ahead.

Order matters: 1 gives the cause; 2 before 3 because gym is the pilot and the copy source; 4 only if 1 says so; 5 last. No task changes any platform code, route or contract.

## Later

- Run actionlint in CI on every pull request, so a broken workflow file fails before merge.
- Real registry push and cluster deploy for gym (registry and cluster [TBC]), then vacation and diet.
- Required status checks on `main`, now that CI would be trustworthy.
- Pin third-party actions to commit SHAs across all workflows.

## Verification

- actionlint (pinned release) reports no errors on all four workflow files.
- After pushing: `gh run list --branch main` shows no deploy run for a docs-only commit, and a successful "Deploy gym" run for a commit touching `platforms/gym/**` (same for vacation and diet).
- `gh workflow run` for each workflow with `staging`, then `production`, succeeds (manual runs need your go-ahead).
- `gh run list --workflow ci.yml` still shows success.
- `pnpm build`, `pnpm check-types`, `pnpm test` and `pnpm company:check` still pass.
