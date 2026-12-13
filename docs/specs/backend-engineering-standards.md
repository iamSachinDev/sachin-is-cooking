# Backend Engineering Standards

Status: planned
Slug: backend-engineering-standards
Platforms touched: libraries and docs first; gym API as the first adopter. Vacation and diet adopt it when they get a backend.
Date: 14 Dec 2026

Legal and security review are needed before production for anything touching health data, consent, retention and backups. No compliance is claimed here.

## Problem

The product spec for GymIsCooking (`smart-profile-import`) already contains many reliability rules, but the repo has no shared backend standard: nothing says which patterns every platform must follow, which are deferred, and how a reviewer or CI checks them. The gym API today is two routes on Fastify with no authentication, database, validation, rate limiting, queue or metrics, and `pnpm test` is not gated in CI. Standards written now cost little; retrofitting idempotency, ownership checks and log redaction after customer data exists is expensive and risky.

Checked in the repo on 14 Dec 2026 (read-only):
- `platforms/gym/services/api` has `app.ts`, `index.ts` and `app.test.ts`; the only runtime dependency is `fastify`.
- `ci.yml` runs build, check-types, `company:check` and gitleaks. No tests, dependency audit or migration checks.
- `docs/decisions/` holds only a template; no ADR exists yet. No constraints file exists.
- Only six vendored skills are installed (`spec-driven-development`, `test-driven-development`, `code-review-and-quality`, `security-and-hardening`, `git-workflow-and-versioning`, `api-and-interface-design`). The brief names eight more that are not installed (see Open questions).
- `smart-profile-import` (draft) already specifies: `Idempotency-Key`, `If-Match` versions, conditional-update confirm, a lease-based job claim, an explicit state machine, 404-not-403 isolation, bounded schema-validated AI output and log canaries.

## Goal and non-goals

- Goal: one short, checkable backend standard for the whole monorepo, each principle classified as Mandatory for MVP, Required before production, Required at scale, or Deferred with a reason. Measurable gates live in one constraints file and CI enforces what it can.
- Not doing in this spec:
  - Writing application code or changing any existing route. Safeguards are built incrementally under each feature's own approved spec.
  - Adopting every pattern everywhere. Distributed locks, circuit breakers, queues and caches are added only when a workflow's failure analysis justifies them.
  - Editing the vendored skills (repo rule) or the `smart-profile-import` spec. Findings that affect it go to its owner session as proposed edits.
  - Inventing numbers. Objectives (RPO, RTO, SLOs, limits, retention) stay [TBC].

## Behaviour

### Classification (the gap analysis)

**Mandatory for the MVP** (before any customer data is stored):
1. Identity from the verified session only; object-level ownership filter on every read and write; deny by default (covered by `smart-profile-import` 1-4).
2. Idempotency on creation and confirm operations, scoped by user and operation; same key with a different payload is rejected (covered, see decision D3 on the status code).
3. Integrity in the database: unique indexes, schema validation, version fields, atomic conditional updates for state transitions. The database is the source of truth.
4. A named state machine for every multi-stage workflow with valid, terminal and retryable states, enforced atomically.
5. One error shape with a request id; request validation, payload size limits and bounded pagination; no stack traces or database errors in responses.
6. Timeouts on every outbound call. An AI provider outage degrades to manual entry and never takes the API down.
7. Structured logging with redaction of health data, tokens and raw AI payloads, proven by a canary test. Fastify's built-in logger is pino; confirm in the Plan whether anything extra is needed.
8. Fail-fast configuration validation at start-up; no secrets in code (gitleaks already in place).
9. Failure-path tests, not only happy paths: duplicate and concurrent requests, stale versions, cross-customer access, invalid AI output, partial write. Concurrency and transaction behaviour is tested against a real MongoDB, not mocks. `pnpm test` runs in CI.
10. Email sign-in safeguards: single-use atomic token consumption, expiry, attempt limits, resend cooldown, enumeration-safe responses, a unique index on the verified email so concurrent sign-ups cannot create two accounts.

**Required before production release:**
11. Readiness and liveness probes. Checked 14 Dec 2026: `infra/k8s/gym/deployment.yaml` already has both on `/health` and sets resources. What remains is making readiness reflect the database once one exists.
12. Backups, point-in-time recovery where hosting supports it, a tested restore, and a rule that deleted customer data is not resurrected after a restore. RPO and RTO [TBC, owner].
13. Metrics (rate, errors, duration; saturation), alerts tied to customer impact, SLOs [TBC], runbooks for the top failure modes.
14. Encryption in transit and at rest; the field-level encryption decision (query limits, key rotation, recovery) recorded in an ADR.
15. CI gates: dependency audit, security scan, migration verification and integration tests on top of today's build, type-check and secret scan.
16. Expand-and-contract migrations; backward-compatible deploys; rollback written down per release.
17. Step-up authentication for export, account deletion and identity change; rate limiting on several dimensions; account-recovery rules.
18. Queue or job mechanism chosen by ADR (see D1) with bounded retries, backoff with jitter, dead-letter handling, replay and graceful shutdown.
19. Data lifecycle table: raw import, uploaded file, extracted data, summaries, temporary data, backups (retention [TBC, Legal]).
20. A load-test baseline and an event-loop-lag check for any CPU-heavy document work.

**Required when scale increases (not before):**
21. Cache-aside caching (never for medical documents, prompts or permissions), request coalescing, cache-key versioning.
22. Circuit breakers and bulkheads beyond plain timeouts; load shedding; distributed tracing across services.
23. Transactional outbox, fencing tokens and distributed locks, only if a workflow genuinely spans stores.
24. Separate worker deployment, worker threads, read replicas, cursor pagination where offset paging stops being safe.
25. Per-customer cost dashboards and AI token budgets by plan.

**Not applicable now or deferred, with reason:**
26. Payments idempotency: no payments exist; revisit with the first payment spec.
27. Mobile OTP safeguards and number-recycling rules: email only at launch (13 Dec 2026).
28. Microservices, and Redis as a hard dependency: not justified; a modular monolith with one datastore meets the stated guarantees.
29. Exactly-once processing: never claimed. The goal is effectively-once outcomes through idempotent operations and durable state.

### Where the standards live (concise, progressive disclosure)
30. One reference page, `docs/backend-standards.md`, holds the 12-question decision framework and the classification. It was written by another session on 14 Dec 2026 (uncommitted at the time of planning), and the merge decision of the same day is to adopt it instead of creating a second page. `AGENTS.md` already points to it. Nothing is duplicated into skills or per-platform files.
31. One constraints file, `docs/constraints.md`, holds the measurable gates: each has a number or a command, an owner and the stage where it is checked. Numbers are [TBC] until the owner sets them.
32. Each significant workflow spec answers the 12 questions in a short table (applied, deferred, or not needed, and why).
33. Hard-to-undo choices get ADRs in `docs/decisions/`: database and replica-set mode, job mechanism, AI provider, field-level encryption, object storage.

### Decisions needed (recommendation first)
- D1. Job mechanism. Recommended: MongoDB-backed jobs (lease plus conditional update, as the draft spec already assumes) for the MVP; BullMQ with Redis only when volume or delay requirements show it is needed.
- D2. Transactions. The draft spec avoids them because replica-set hosting is [TBC], but the brief asks for transactions on import confirmation and account creation. Recommended: decide hosting first. If a replica set is available, use short transactions for confirm; if not, keep idempotent upserts and document why.
- D3. Status for an idempotency key reused with a different body: the draft spec uses 422; the brief says "conflict". Recommended: keep 422 for payload mismatch, 409 for state conflicts, 412 for stale versions, and document the choice once in the API standard.

## Open questions

- [TBC] Owner of the backend standard and of `docs/constraints.md` [TBC, owner].
- [TBC] Skills. The brief names eight skills that are not installed: `constraint-driven-development`, `doubt-driven-development`, `source-driven-development`, `incremental-implementation`, `performance-optimization`, `observability-and-instrumentation`, `documentation-and-adrs`, `ci-cd-and-automation`. Repo rules say vendored skills are not edited and are upgraded by re-copying from `addyosmani/agent-skills`. Do you want them added, and from which commit? Until then this spec uses the six installed skills.
- [TBC] Does this standard also bind vacation and diet now, or only when they get a backend? Recommended: gym first.
- [TBC] RPO, RTO, SLOs, rate and size limits, retention periods, quotas.
- Resolved 14 Dec 2026: `infra/k8s/gym` defines readiness and liveness probes and resources (see item 11).
- [TBC] Hosting: MongoDB replica set or not, object storage, region, secrets store (shared with `smart-profile-import`).
- [TBC] Legal and security review of retention, backups and deletion-versus-restore.

## Tasks

Planned 14 Dec 2026. No `@sic/contracts` change and no route change, so no platform rebuilds because of this spec. Tasks 1 to 3 and 7 to 10 are documentation; tasks 4 and 5 change CI. Application safeguards (idempotency, ownership checks, state machines, redaction) are built under each feature's own spec, not here. Decisions D1 and D2 get ADRs below; D3 is closed because the reference page already fixes 422, 409 and 412.

- [ ] 1. Adopt the reference page.
  - Acceptance: `docs/backend-standards.md`, ADR `docs/decisions/0001-backend-standards-applied-by-risk.md` and the `AGENTS.md` "Backend standards" section (written by another session, uncommitted in the main folder) are committed by their owner session, and the owner approves the ADR (status `proposed` to `accepted`) [TBC owner]. This task copies and edits none of them.
  - Verify: `git log -- docs/backend-standards.md docs/decisions/0001-backend-standards-applied-by-risk.md` shows commits; `grep -n "backend-standards" AGENTS.md` finds the section; `pnpm company:check` and `gitleaks git --redact --no-banner .` pass.
  - Files: those three, owned by the other session.
- [ ] 2. Reconcile the two classifications.
  - Acceptance: every item 1 to 29 above maps to a section of the reference page or is marked dropped, in a short checklist added to this spec. Known differences to settle: (a) load-test baseline: before production here, at scale there [TBC owner]; (b) home of the measurable gates: `docs/constraints.md` here, a table inside the reference page there [TBC owner]. The reference page wins where the owner has no preference.
  - Verify: the checklist has no unmapped item; owner reads it.
  - Files: this spec; `docs/backend-standards.md` only if the owner approves a change.
- [ ] 3. Add the 12-question "Backend review" subsection to the spec template.
  - Acceptance: `docs/specs/TEMPLATE.md` has an optional "Backend review" subsection with the 12 questions, one line each, and keeps all existing headings.
  - Verify: `grep -c "Backend review" docs/specs/TEMPLATE.md` returns 0 before and 1 after; `pnpm company:check` passes.
  - Files: `docs/specs/TEMPLATE.md`.
- [ ] 4. Run tests in CI.
  - Acceptance: `ci.yml` runs `pnpm turbo run test` for affected workspaces on pull requests (same filter as build) and for all workspaces on `main`. Today only `@sic/gym-api` defines `test`. Done once here; `smart-profile-import` prerequisite 2 points to this task. Ask first: CI change.
  - Verify: `actionlint .github/workflows/ci.yml` is clean; on a throwaway branch a deliberately failing test makes the CI job fail, then it is removed.
  - Files: `.github/workflows/ci.yml`.
- [ ] 5. Add a dependency audit gate.
  - Acceptance: `ci.yml` runs `pnpm audit --audit-level=high --prod`. Whether it blocks merges or only warns, and the severity threshold, are [TBC owner]. Ask first: CI change.
  - Verify: run the command locally and record the result in the task; `actionlint` is clean; if it blocks, a known-vulnerable test dependency on a throwaway branch fails the step.
  - Files: `.github/workflows/ci.yml`.
- [ ] 6. Decide lint tooling.
  - Acceptance: ADR `docs/decisions/0002-lint-tooling.md` records the choice (for example ESLint via `catalog:`) or an explicit deferral. No config or dependency is added until the owner approves. The current baseline is recorded: root `pnpm lint` exists, but no workspace defines `lint`. Ask first: new dependency.
  - Verify: the ADR has every section of `docs/decisions/TEMPLATE.md`; the baseline result of `pnpm lint` is pasted into Context.
  - Files: `docs/decisions/0002-lint-tooling.md`.
- [ ] 7. ADR for the job mechanism (D1).
  - Acceptance: `docs/decisions/0003-job-mechanism.md` records MongoDB-backed jobs (lease plus conditional update) for the MVP, and BullMQ with Redis only when a measured need appears. It cites `smart-profile-import` behaviours 13 and 17.
  - Verify: all template sections present; both options listed with why not.
  - Files: `docs/decisions/0003-job-mechanism.md`.
- [ ] 8. ADR for transactions and hosting (D2).
  - Acceptance: `docs/decisions/0004-transactions-and-hosting.md`, status `proposed`, states that the choice waits for the MongoDB replica-set hosting decision [TBC], and records the fallback (idempotent upserts plus a repair re-run).
  - Verify: all template sections present; the open dependency is named as [TBC].
  - Files: `docs/decisions/0004-transactions-and-hosting.md`.
- [ ] 9. Create the constraints file, only if task 2 chooses it as the home of the gates.
  - Acceptance: `docs/constraints.md` lists each gate with a command or a number, an owner and the stage where it is checked. Gates that exist today (build, type-check, secret scan, company check) match `ci.yml`; the rest are [TBC]. If task 2 puts the gates in the reference page, this task is dropped and recorded here.
  - Verify: every row has a command or [TBC]; the four present gates match `.github/workflows/ci.yml`.
  - Files: `docs/constraints.md`.
- [ ] 10. Hand the backend review to the feature specs.
  - Acceptance: the 12-question table for `smart-profile-import` and `gym-web-dashboard` is written as proposed text and sent to their owner session. This task does not edit either spec; the owner commits the answers.
  - Verify: both specs show a non-empty "Backend review" subsection after the owner commits it.
  - Files: none here; `docs/specs/smart-profile-import.md` and `docs/specs/gym-web-dashboard.md` are owned elsewhere.

## Later

- Follow-up specs that the standards require and that do not exist yet: email authentication and the MongoDB store (prerequisites of `smart-profile-import`); gym API operations (readiness that includes the database, rate limiting, payload limits, metrics, runbooks); data recovery (backups, restore test, RPO and RTO, deletion-after-restore).
- ADRs owned by those specs: field-level encryption and key management, AI provider, object storage, MongoDB replica-set hosting.
- Adding the eight skills named in the brief by re-copying from `addyosmani/agent-skills` (owner decision).
- A reusable idempotency and state-transition helper in `libraries/shared`, only after a second workflow needs it.
- Property-based and fault-injection tests; load testing beyond the baseline.
- Tracing, caching and per-customer cost tracking (see items 21-25).

## Verification

- This stage is documentation only: the spec is reviewed against `docs/specs/TEMPLATE.md`, every number is [TBC] or sourced from the repo, and `pnpm company:check` and gitleaks pass.
- Each Mandatory item above names the spec that implements it, and the Plan gives it a failing test first.
- Independent review by a different agent or a fresh subagent before approval, as the ADLC requires.
