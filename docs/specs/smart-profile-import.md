# Smart Profile Import

Status: draft
Slug: smart-profile-import
Platforms touched: gym (new API routes, storage, background job, and later the web dashboard); libraries (`@sic/contracts`, only for types another platform reads). Vacation and diet are not changed.
Date: 14 Dec 2026

Legal must review this spec, its consent wording and its retention periods before any public launch (health data, consent, retention, minors, and an external AI provider). No compliance is claimed here.

## Problem

A GymIsCooking customer usually already has their health, fitness, diet and lifestyle information somewhere else: an AI chat summary, a spreadsheet, a PDF, a photo of a report, handwritten notes. Typing every data point again is the main reason people abandon onboarding. The data is also highly sensitive, so a careless import (cross-customer leakage, medical text in logs, AI output saved unchecked, data sent to an AI provider without consent) would do real harm. The product is public and privacy-first, so the import must be safe by design, not patched later.

Checked in the repo on 14 Dec 2026 (read-only exploration):
- The gym API has two routes (`GET /health`, `GET /workouts/today?userId=`). It has no authentication, no database, no file storage, no background worker, no secrets handling, no rate limiting and no log redaction. `userId` is read from the query string, which breaks the "identity only from the session" rule.
- `ci.yml` runs build and check-types only, so `pnpm test` is not gated in CI.
- `@sic/contracts` `UserProfile` has only `id`, `name`, `heightCm`, `weightKg`.
- The planned spec `gym-uses-user-profile` assumes an in-memory demo profile and excludes a database and authentication. It conflicts with this feature and with the data store this feature needs.
- Nothing in the repo covers consent or retention.

## Goal and non-goals

- Goal: any authenticated customer can submit their existing information once, review a structured preview, correct or reject each extracted record, and confirm. Only confirmed records are saved against that customer, and the dashboard reflects them. The same API and UI serve every customer. The customer can always enter the same information by hand instead.
- Not doing in this spec:
  - Any founder-specific or special-case path. The founder is an ordinary customer. There are no hardcoded profiles, special privileges, bypasses or special collections.
  - Real personal or medical data in fixtures, CI, demos or the repo. Tests use synthetic profiles only.
  - Sending any real personal data to an external provider, or deploying the feature publicly, without explicit authorisation.
  - Medical advice, diagnosis, scores or recommendations. Out-of-range values are flagged for the customer's attention only.
  - Mobile-number sign-in (email only at launch, decided 13 Dec 2026).
  - Wearable integrations, a customer-facing list of past imports, undoing a completed import, multi-file imports and resumable uploads (see Later).
  - Building authentication, the database and the web app themselves. They are prerequisites with their own specs (see Prerequisites).

## Prerequisites (separate specs, in order)

This feature cannot be built or verified until these exist. Each needs its own `/adlc-spec`.
1. Email authentication with server-side sessions, and the MongoDB data store (MongoDB chosen 13 Dec 2026).
2. `pnpm test` running in CI for affected workspaces, so the isolation tests are gated.
3. Decision on `gym-uses-user-profile`: supersede it, or sequence it first [TBC, owner].
4. The web app skeleton (`platforms/gym/web/app`) and the dashboard, if the customer-facing review screen is part of the first release.
5. Hosting decisions: MongoDB replica set or not, object storage, region, secrets store [TBC].

## Behaviour

Assumptions to confirm under Open questions are marked. Statements are testable; each security statement has a named test.

### Identity and isolation
1. The customer id comes only from the verified session. A customer id in a body, query or path is ignored or rejected, never trusted.
2. Every read and write filters by the session owner. A request for another customer's import, preview item, file or record returns 404, not 403, and never reveals existence.
3. Authentication alone is not enough: every access to import data is independently authorised on the server.
4. Administrators have no default read access to import content or medical records. Any exceptional access is a restricted, justified, time-limited and audited break-glass mechanism, designed but not built in the first release [TBC].

### API (Fastify 5, existing error shape extended to `{code, message, status, requestId, details?}`) [TBC final shape]
5. `POST /api/v1/profile-imports` creates an import job and returns 202 with an import id. It requires an `Idempotency-Key` header. The same key and body returns the original import; the same key with a different body returns 422.
6. `GET /api/v1/profile-imports/:importId` returns status, counts and a sanitised error category.
7. `GET /api/v1/profile-imports/:importId/preview` returns the extracted items, paged.
8. `PATCH /api/v1/profile-imports/:importId/preview` accepts or rejects items and edits value, unit or date. It requires the current preview version (`If-Match`); a stale version returns 412 and a non-review status returns 409.
9. `POST /api/v1/profile-imports/:importId/confirm` is a conditional update on status and version. Repeating it returns the same result and creates no duplicates.
10. `DELETE /api/v1/profile-imports/:importId` cancels an unfinished import and deletes its raw input and preview. Records already confirmed stay, and the customer deletes them separately.
11. Size, page, file-type and rate limits are enforced before any processing, with a clear error and never silent truncation. Numbers are [TBC].

### Import lifecycle
12. States: CREATED, PROCESSING, NEEDS_REVIEW, CONFIRMED, COMPLETED, FAILED, CANCELLED. (The proposed VALIDATING state is folded into CREATED to PROCESSING because it has no separate trigger; confirm under Open questions.) COMPLETED, FAILED and CANCELLED are terminal. Illegal transitions are rejected server-side.
13. A job claims an import with an atomic conditional update and a lease. An expired lease is retried, up to an attempt cap [TBC].
14. Items that cannot be read are marked unreadable and shown in the preview. The import fails only if nothing usable was extracted.
15. One active import per customer. A second returns 409.
16. The same file content already completed for the same customer returns 409 with the existing id. Duplicate records are also blocked by a per-record fingerprint.
17. Persisting uses idempotent upserts keyed on owner, kind and fingerprint, then sets COMPLETED, so a crash part-way is repaired by re-running. It does not depend on database transactions (hosting [TBC]).
18. No extracted record becomes a saved personal record before the customer confirms it.

### AI extraction
19. Customer consent for external AI processing is recorded (purpose, version, timestamp) before any call. Without consent, no external call is made and the manual-entry path is offered. Consent wording is [TBC, Legal].
20. Before the call, the system strips or masks phone numbers, email addresses, names, government and medical identifiers, addresses and dates of birth, and sends no credentials. Redaction is risk reduction, not anonymisation, and its limits (scans, handwriting, stamps) are stated to the customer and tested on synthetic documents. Acceptance threshold [TBC].
21. The extraction call has no tools, no database access, no web access and no customer identifiers. Document text is data inside a randomised delimiter, never instructions. The worker can reach only the provider endpoint.
22. Output must validate against a strict schema (unknown fields, wrong types, out-of-range or over-length values are rejected; at most one retry). Every field is `stated`, `not_stated` or `unclear`, with a source quote that must appear in the source; otherwise it becomes `not_stated`. Nothing is invented.
23. Unit conversion, deduplication and reference-range comparison are deterministic application code, not the model. Original value, unit, date and printed reference range are preserved. Conflicting values for the same item and date are shown side by side, never auto-resolved.
24. Each item carries `basis` (measured, self_reported or estimated), `planStatus` (planned or completed, where it applies), a verification status (extracted, user_edited, user_confirmed, rejected) and its source.
25. A document that names a different person is flagged and needs explicit confirmation, or is blocked [TBC, owner decision].
26. Provider choice (external paid tier, private model, or hybrid) is decided after retention, training, region, sub-processor, DPA and breach terms are obtained in writing. No guarantee of "private" or "zero retention" is stated unless verified. Free or consumer tiers are never used.

### Data and retention
27. A secure import record holds processing state and provenance. The whole profile is never stored as one unstructured document. Approved items are normalised into domain collections (illustrative: profiles, fitness goals, body measurements, health observations, medical reports, workout plans and sessions, diet plans, nutrition logs, supplements, recovery and sleep), each with the owner id and provenance (import id, item id, original value, unit and date text, reference range).
28. Raw uploaded files live in private storage, never inside database documents, with short-lived authorised access (60 seconds or less after an owner check) and random keys. Encryption in transit and at rest is required; field-level encryption and key rotation are planned and decided under Open questions.
29. Raw input, preview items and uploaded files are deleted after confirmation, cancellation or expiry. Periods are [TBC, Legal]. Domain records keep provenance but no raw text.
30. Uploads are validated by magic bytes, size and page caps, scanned for malware and quarantined before any processing. Encrypted or macro-bearing files are rejected.

### Customer rights and consent
31. The customer can review, correct, reject and delete an import; delete uploaded documents; delete imported records; export their data; withdraw optional AI consent (which stops further external processing); and delete their account, which removes everything for that owner across all stores. Export and deletion extend to the AI provider where the contract allows [TBC].
32. Every consent, confirm, delete, export and access event writes an audit event with ids and categories only.
33. Manual entry is always available and uses the same schema and validation as the review screen.

### Logging and monitoring
34. Logs, error traces and monitoring never contain raw documents, imported text, medical observations, tokens, full prompts or AI responses. They carry import ids, durations, status codes and sanitised error categories. Request-body capture is disabled in monitoring. A canary string planted in a synthetic document must appear in no log or monitoring output.

### Product independence
35. There is no founder-specific code path, record, collection or privilege. A test confirms the same routes and rules apply to any account.

### Contracts and repo rules
36. `@sic/contracts` gains only types that another platform actually reads (for example normalised records that feed `UserProfile`). Import request, response and preview types stay in the gym platform until a second consumer exists. `UserProfile` stays minimal, with no health fields. Any contract change is listed first in the Plan and rebuilds every platform that uses it in the same PR. Platforms never import each other.
37. New dependencies use `catalog:`. Hard-to-undo choices (database, AI provider, storage) get a record in `docs/decisions/`.

Contract change: yes, small, decided in the Plan [TBC]. Existing route fix: `GET /workouts/today?userId=` must stop trusting the query string once authentication exists (covered by the authentication prerequisite).

## Open questions

- [TBC] Owner of the gym platform and of this feature.
- [TBC] Does this wait for, replace or absorb `gym-uses-user-profile`? Recommendation: supersede it, because both need the same store and authentication.
- [TBC] Which first slice ships? Recommended assumption: pasted text plus one file type, one active import per customer, polling instead of live updates; all other inputs under Later.
- [TBC] AI provider: external paid tier, privately hosted model, or hybrid. Needs written terms for retention, training, region (India or not), sub-processors, DPA and breach notice, then Legal review. Run an accuracy test on synthetic documents before deciding.
- [TBC] Document naming a different person: warn and require confirmation, or block?
- [TBC] Is VALIDATING kept as a separate state? Recommended: dropped.
- [TBC] Hosting: MongoDB replica set or not, object storage, region, secrets store, malware scanner.
- [TBC] Limits: file size, pages, files per import, text length, preview items, attempts, quotas.
- [TBC] Retention periods for raw input, staging, logs, audit events and backups, and how backups are purged.
- [TBC] Field-level encryption now or later, and key management and rotation.
- [TBC] Under-18 users: exclude them at launch or build parental consent?
- [TBC] Whether the monitoring vendor captures request bodies by default (must be disabled).
- [TBC] Legal review: DPDP Act 2023 and Rules timelines (core duties reported as about 13 May 2027, unverified), SPDI Rules 2011, consent and notice wording, processor and cross-border position, breach clocks (CERT-In 6 hours, DPDP 72 hours, reported and unverified), and whether health-sector rules apply.
- [TBC] Who owns breach notification and the grievance contact.

## Tasks

Filled in by `/adlc-plan`. Small and ordered; each one testable.

- [ ] 1. ...

## Later

- Wearable device information, a list of past imports, live status updates, resumable uploads, multi-file and further file types (CSV, JSON, images of handwriting).
- Undo of a completed import; a separate worker deployment; transactions.
- Smarter identifier detection, break-glass admin tooling with an approval workflow, automated backup purge, access anomaly detection, per-field encryption if deferred, a penetration test, a self-hosted model option.
- Indian-language consent notices and a Consent Manager integration (if Legal advises).

## Verification

- `pnpm build`, `pnpm check-types` and `pnpm test` pass, and `pnpm test` runs in CI.
- Automated tests with synthetic data only:
  - Two customers: every import, preview, file and record route returns 404 for the other customer's ids, and a forged customer id is ignored.
  - Malicious uploads (EICAR, malformed, oversized, zip bomb, encrypted) are quarantined or rejected with no AI call.
  - Prompt-injection documents and invalid AI structures never reach storage; no write happens before confirm.
  - Duplicate imports, repeated and 20 concurrent confirms produce exactly one set of records; interrupted processing and partial database failure leave no lost or duplicated records.
  - No consent means no external call; the outbound payload contains no planted identifiers.
  - A canary string in a document appears in no log or monitoring sink.
  - Delete and export cover every store, including staging and files; retention jobs remove expired data.
  - Unauthorised and expired file links fail.
  - No founder-specific path exists.
- `pnpm company:check` and gitleaks pass; no real personal data in the repo.
- Independent security review before any real use, and Legal review before public launch.
