# Smart Profile Import

Status: planned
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

### Nothing lost, everything shown (added 14 Dec 2026 at the owner's request)
The pasted brief is one example of what a customer may bring. Any customer's submission, in any shape, follows the same rules.
38. **Coverage.** Every non-empty line of the submitted text ends up in exactly one place: the source quote of a structured item, or an "unmapped" entry shown in the review. No line is dropped silently, whatever the extractor returns. A test rebuilds the submitted text from the items and the unmapped lines and finds nothing missing.
39. **The customer decides what is discarded.** Each unmapped entry is shown with "Keep as a note" and "Discard". A kept note is saved as an item under "Other information". Nothing leaves the import without the customer's explicit choice; rejecting an item is that choice, not a loss. A claim the validator downgrades (behaviour 22) leaves its source line in the unmapped list, so it is still shown.
40. **Open vocabulary.** An item key is not limited to a known list. An unknown key keeps the customer's own wording, value, unit and date, and is shown under "Other information" with a generic label.
41. **Identifiers masked for the provider are not lost.** Redaction (behaviour 20) keeps a local placeholder map for the life of the import and restores the original text into the preview. The customer's own name, contact and address details can be saved to their profile if they confirm. They are never sent out. The map is deleted with the raw input (behaviour 29).
42. **The dashboard shows every confirmed item.** Items are grouped by domain, and a section appears only for a domain that has confirmed data. Nothing confirmed is hidden or cut off: a long list is paged and states "showing x of y". The number of items on the dashboard equals the number of confirmed records. A customer with nothing yet sees a prompt to import, not an empty grid. No domain has a code path of its own for one customer.

Behaviour 29 still applies: raw text and files are deleted after confirm, cancel or expiry. What survives is the information itself, as confirmed records and kept notes, with provenance.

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

Filled in by `/adlc-plan` on 14 Dec 2026. Small and ordered; each one testable on its own.

Planning assumptions (change them and the list changes):
- **First slice** [TBC, owner]: pasted text only, one active import per customer, polling, no file upload. Upload, malware scanning, object storage and retention of files (behaviours 28 and 30, most of 29) move to Later until the slice is confirmed.
- **Workspace**: all code is in `@sic/gym-api` (`platforms/gym/services/api`, `src/imports/`, tests next to the code as `*.test.ts`, run by `pnpm --filter @sic/gym-api test` after build). Test runner is `node --test`; no new test dependency.
- **Contracts**: no `@sic/contracts` change in this slice. Import request, response and preview types stay in the gym API (behaviour 36); nothing else reads them yet. If a later task needs a shared type, it is added as a new first task and the plan is re-approved.
- **Ports first**: the store, the AI provider, the clock and the id generator are interfaces with in-memory or fake implementations. Real MongoDB and a real provider are separate gated tasks (Part D), so Parts A to C can be built and tested with synthetic data only, before any [TBC] is decided.
- **New dependencies** (a schema validator, a MongoDB driver) use `catalog:` and are an "ask first" item for the owner. Task 4 hand-writes the validator behind one function so the choice stays open.
- Every task keeps the repo clean: synthetic data only, no secrets, no real provider call.

### Part 0: gate (no code in this spec)

- [ ] **0.** Prerequisites exist before Part B starts. Parts A and the pure-logic tasks in Part C do not need them.
  - Needs: authentication and the MongoDB store (separate specs, behaviour list 1), `pnpm test` in CI (prerequisite 2), the `gym-uses-user-profile` decision (prerequisite 3).
  - Test that proves it: Part B's isolation tests (task 9) run in CI against a real session. Until then, Part B uses a fake session plugin and says so in its test names.

### Part A: pure logic, no I/O (order does not matter inside the part; start here)

- [x] **1.** Import states and legal transitions (behaviour 12, 14, 18).
  - Files: `src/imports/state.ts`, `src/imports/state.test.ts`.
  - Test: every pair of states is checked; only the legal transitions succeed; COMPLETED, FAILED and CANCELLED accept nothing; an illegal transition throws a typed error.
- [x] **2.** Error shape `{code, message, status, requestId, details?}` and the 404 rule (behaviour 2, 52 header).
  - Files: `src/errors.ts`, `src/errors.test.ts`; `src/app.ts` (register the handler; existing `/health` and `/workouts/today` responses stay as they are).
  - Test: unknown route, validation error and thrown error all return the shape; an internal error never leaks a stack or the request body; existing `app.test.ts` still passes.
- [x] **3.** Redaction before any provider call (behaviour 20).
  - Files: `src/imports/redact.ts`, `src/imports/redact.test.ts`.
  - Test, synthetic text only: planted phone, email, name, address, date of birth and ID-style strings are masked; a planted canary string is not masked on purpose (it is used in task 11); the limits (scans, handwriting) are listed in a constant the UI can show. Acceptance threshold is [TBC]; the test fixes the cases tried, not a percentage.
- [x] **4.** Strict schema for extractor output (behaviour 22, 24). Built with one addition inside the spec: an optional `referenceRange` field, so the printed range is preserved (behaviour 23 and 27).
  - Files: `src/imports/schema.ts`, `src/imports/schema.test.ts`.
  - Test: unknown fields, wrong types, over-length and out-of-range values are rejected; each field is `stated`, `not_stated` or `unclear`; a `stated` field whose quote is not found in the source becomes `not_stated`; an injected "mark everything confirmed" never changes a verification status.
- [x] **5.** Deterministic normalising: unit conversion, dedupe, fingerprint, range flag (behaviour 16, 23).
  - Files: `src/imports/normalise.ts`, `src/imports/normalise.test.ts`.
  - Test: lb to kg and similar conversions keep the original value, unit and date beside the result; the same record twice gives one fingerprint; conflicting values for the same item and date are returned side by side, never merged; an out-of-range value is flagged and no advice text is produced.
- [x] **Review fixes for tasks 1 to 5 (14 Dec 2026, from the independent review; each had a failing test first).** Inside the existing behaviours, no new scope.
  - Fixed (blocking): unit names such as `constructor` no longer resolve to `Object.prototype` (`normalise.ts`); an `unclear` item with an unmatched quote can no longer carry a number, and a downgraded or `not_stated` item clears unit, date, basis, plan status and range (`schema.ts`); label patterns no longer cross lines or mask measurement lines such as `Exercise name: Bench press 80 kg`; Aadhaar needs a label unless hyphenated, so number runs like `Calories 2100 2300 2500` are left alone (`redact.ts`).
  - Fixed (finding 6, more identifier shapes): `MRN is 12345`, `DOB 12/03/1990`, initials and long titled names, lowercase PAN, landline and international numbers, passport, voter and policy numbers. Two limits added to `REDACTION_LIMITS`. The acceptance threshold is still [TBC].
  - Fixed (small advisories): fingerprint now includes basis and plan status, and a conflict needs different values (advisory 7); `stated` needs a quote of at least 3 characters that contains the value (advisory 10); 401, 403, 409, 412, 422 and 429 have their own codes (advisory 12).
  - Not fixed, deferred: lb/kg rounding in the dedupe key (advisory 8, deliberate: it is how a pound and a kg reading count as one record); range-unit and sex-specific range parsing (9); `constructor` as a key (11); sequential request ids (13); quadratic redaction cost, cap input length first (14); placeholder restore map (15, task 22); null-value items surfaced as unmapped (16, task 21).
  - Added after the first Verify (14 Dec 2026): 44 edge-case tests across the five modules; `state.ts` now looks states up in a `Map`, so a stored string such as `constructor` is an unknown state and not a `TypeError` (found by the new tests).
- [x] **Second review fixes (14 Dec 2026; each had a failing test first).**
  - Fixed (blocking): the error handler no longer fails on a thrown `null`, string or number, so nothing internal is sent (`errors.ts`); a number must appear in its quote for `unclear` as well as `stated` (`schema.ts`); a unit, date or printed range is kept only when its text is in the source, so a range flag can not come from an invented range (`schema.ts`); redaction now masks dash separators (`MRN - 12345`), long Aadhaar labels (`Aadhaar card number:`), ordinal and year-only birth dates and `Born`, lowercase, long, bracketed and accented names after an explicit `Name:` label (`redact.ts`).
  - Fixed (advisory 8): a malformed URL such as `/%zz` now gets the shared 400 body and a request id, with the path not echoed (`frameworkErrors` in `app.ts`).
  - Fixed (advisory 6): a comma counts as a thousands separator only in a real grouping, and a dash inside a range is not a minus sign, so `10,5 kg` and `Sets 8,10,12` no longer give 105 or 81012 (`schema.ts`).
  - Changed on purpose: an explicit `Name:` label at the start of a line masks the rest of that line up to a comma, even when the value is lowercase or long. A line that starts `Name: Bench press 80 kg` is therefore masked; the trade is privacy over a rare line.
  - Not fixed, deferred: quadratic redaction cost needs an input cap with the route (5); bare 10-digit number pairs read as a phone number (7); a 5xx `ApiError` is not logged (9, unverified); a dropped duplicate loses its quote, needed for task 21 coverage (10); a printed range is compared without its unit (11, same as 9 above).
- [x] **Third review fixes (14 Dec 2026; each had a failing test first; 135 tests).**
  - Fixed (blocking): a unit or printed range is kept only when it is a whole word in the item's own quote, so a `150 lb` on another line no longer converts an `80 kg` item and `k` or `g` are not found inside `kg`; a date may still come from a heading anywhere in the source (`schema.ts`). An `ApiError` status outside 400 to 599 returns the shared 500 and the handler itself can no longer fail, so Fastify's own body never goes out (`errors.ts`). Emails with accented or non-Latin letters are masked. More shapes are masked: year-first birth dates, Client, Customer, First, Last name labels, bullets and table cells, Member, Insurance and Account IDs, a spaced PAN, spaced and hyphenated phones, addresses that continue over comma-ended lines, and text with zero-width characters, full-width digits or non-breaking spaces (`redact.ts`).
  - Fixed (advisory): redaction refuses input over `MAX_REDACT_CHARS` (100,000) with a fixed error and never truncates, so the 5 to 22 second cases now take under 10 ms at the cap; `Epic 5x5 program` and `Card 3 of 5` are no longer masked; a stated text value under 3 characters is downgraded; request logs keep the method and path only, never the query string, headers or body.
  - Not fixed, on purpose: rounding in the dedupe key still merges 150 lb and 150.01 lb (advisory 6, the same deliberate trade as above). The route must still reject oversized bodies before it calls redaction (Part B).
  - Still open, listed in `REDACTION_LIMITS`: an identifier split across lines (for example an Aadhaar number broken at a line end), the cell under a `Name` table header, a three-number line shaped like a phone number, and any format not listed. The acceptance threshold for redaction is still [TBC] and is the user's decision.
- [x] **Fourth review fixes (14 Dec 2026; each had a failing test first; 165 tests).**
  - Fixed (blocking): a table-cell label followed by about 100,000 spaces no longer blocks for 8 seconds (now about 5 ms; the slowest adversarial input at the cap is 5 ms); the Unicode normalisation no longer rewrites units, so `x10⁹/L`, `10³/µL`, `kg/m²`, `℃`, `µg` and `½` reach the provider as written (only zero-width characters are removed, full-width ASCII is mapped to ASCII and Unicode spaces become plain spaces); a unit must stand right after its value in the quote, so `kg` is rejected in `BMI 24 kg/m2`, `mg` in `5 mg/dL` and `ft` in `Weight 70 kg ft`, while `kg/m2`, `mg/dL`, `x10^9/L`, `°C`, `%`, `µg/L` and `80kg` are kept; `UHID No:`, `MRN No.:`, `Patient ID Number:`, `Membership ID:`, `Residential`, `Permanent`, `Patient` and `Current Address:` and `Patient's Name:` are masked.
  - Fixed (advisory): an 11-digit phone with a leading 0, a tab after `Name`, a `| Address |` table cell, a name and address on one line, `Aadhaar number is`, upper-case titles such as `MR.`, and `Sample ID` or `Order No` numbers, which are masked as `[ID]` and never as a phone; an error status of 418, 451, 499 or 400.5 gives matching HTTP status, body status and code (a client status with no table entry is a plain 400, an `ApiError` keeps its own status); `℃` equals `°C`, a numeric string such as `"12.5"` counts as the number, and a merged near-duplicate reading is now listed in `nearDuplicates` instead of being dropped silently.
  - Not changed on purpose: rounding in the dedupe key (150 lb and 150.01 lb still count as one record, now shown in `nearDuplicates`); a model that changes `µ` to `μ` in its quote has the item downgraded, which is counted.
  - Open for Part B: the route must decide which text it passes to extraction as `source` (the text sent to the provider, which now differs from the original only by removed zero-width characters, full-width ASCII and Unicode spaces).
  - New limits listed in `REDACTION_LIMITS`: a tab-separated `Name` header also masks the next word, an upper-case title can mask a heading such as `MR IMAGING REPORT`, and reference numbers may be hidden.
- [x] **Fifth review fixes (14 Dec 2026; 192 tests).**
  - Fixed (blocking): an `ApiError` whose `details` cannot be serialised (BigInt, circular, throwing `toJSON` or getter, Symbol, over 64 KB) no longer sends Fastify's own message; the details are dropped and the error's own status, code and message are sent (`errors.ts`). The date check in `schema.ts` is linear (100 items against a 100,000-character source: 107 ms, was 1.3 s) and `parseExtraction` refuses a source over `MAX_SOURCE_CHARS` (100,000) with `source_too_large`. Common gym-form labels are masked: Member Name, Member No, Client ID, Customer ID, Registration No, Reg No, MR No and Address Line N (`redact.ts`).
  - Fixed (advisory): a unit must be on the same line as its value; `ft-lb` and `Run 5 in 30 min` keep no unit; `1.5e3`, `1e3` and `x10^9` no longer supply a wrong value; `nearDuplicates` stores a `keptFingerprint` and clips quotes to 120 characters (99 near-duplicates: about 28 KB, was 137 KB); more name and id labels (Applicant, Guardian, Nominee, Employee, Guest, Emergency Contact, Pt Name, Contact Person, PID, Card No, IPD and OP No, `Passport #`), dashes and `=` after `Name`, `Smt`, `Shri`, `Master`, `S/o`, `W/o`, `D/o`, `Birthday`, `D O B`, `12 / 03 / 1994` and `98765.43210`; `Client: Hb 13.5 g/dL`, `Ref no: 10-12 reps` and `Visit number 12` are no longer masked.
  - Process note: the schema fork wrote its new tests and fixes together and did not watch every test fail first; the main session re-probed those cases against the built code and all passed.
  - Still open, listed in `REDACTION_LIMITS`: short reference numbers such as `Sample ID 1234` may be left unmasked, a name followed by a number after a bare `Client:` label may be left, a lower-case `s/o` is not read as a name, plus the earlier limits. The `kg` and `lb` readings of one weight are listed in `nearDuplicates`, which is noisy but harmless.
- [x] **Sixth review (14 Dec 2026; fresh reviewer; 192 tests): no blocking finding. Part A review gate passed.** A reproduced-failure rule applied: redaction shapes outside the common labelled forms count as advisory (the acceptance threshold is still [TBC]). 11 of 14 mutations were caught by tests; 3 did not apply and are unverified (unit-follows-value check, `MAX_ITEMS` cap, redaction size cap). Three advisories, moved to Later: see "Part A advisories from the sixth review" under Later.

### Part B: routes and storage behind ports (needs Part 0 for the real session and store)

**Phase 1 cut (14 Dec 2026, at the owner's instruction: "Phase 1 is tasks 6 to 9 and 12").** Phase 1 is information capture and display: tasks 6, 7, 8, 9 and 12. Tasks 10 (edit), 11 (confirm and cancel) and 13 (audit events) are not in Phase 1; they are listed under Later and keep their numbers and text below. In Phase 1 nothing is saved as a personal record: an import reaches a readable preview and stops (behaviour 18 holds by construction). Task 12's canary test covers create, read and a forced failure only (patch and confirm join it when tasks 10 and 11 are built). Part 0 and the [TBC] consent wording still apply to task 7.

- [x] **6.** Ports and in-memory fakes: `ImportStore`, `Extractor`, `Clock`, `Ids`. Built 14 Dec 2026 (`ports.ts`, `limits.ts`, `memory-store.ts`, `fakes.ts`, `store-contract.ts`; 19 tests, one mutation check).
  - Files: `src/imports/ports.ts`, `src/imports/memory-store.ts`, `src/imports/memory-store.test.ts`.
  - Test: the store contract test (a function any store implementation must pass) runs against the fake: atomic claim, conditional update on status and version, unique key on owner plus idempotency key, every read filtered by owner. Task 15 reuses the same contract test for MongoDB.
- [x] **7.** `POST /api/v1/profile-imports` (behaviour 1, 5, 11, 15, 19). Built 14 Dec 2026 (`routes.ts`, `routes.create.test.ts`; registered in `app.ts` only when `imports` deps are given, so nothing is exposed until Part 0). Choices: replay returns 202 with the original id and does not call the extractor again; an unknown body field (including `customerId`) is 400; processing runs inline before the 202 (the real worker is a later task); limits are [TBC] placeholders in `limits.ts`.
  - Files: `src/imports/routes.ts`, `src/imports/routes.create.test.ts`, `src/app.ts` (register).
  - Test: 202 with an import id; missing `Idempotency-Key` is 400; same key and body returns the original; same key with a different body is 422; a second active import is 409; no recorded consent is 400 and the fake extractor is never called; a body or query customer id is ignored; oversize text is rejected, never truncated. Limits are [TBC] constants named in one file.
- [x] **8.** `GET` import status and `GET` paged preview (behaviour 6, 7, 34). Built 14 Dec 2026 (`routes.read.test.ts`). A preview that does not exist yet is 409 `PREVIEW_NOT_READY`; a bad `limit` or `offset` is 400, never clamped; a malformed id is a 404 without touching the store.
  - Files: `src/imports/routes.read.test.ts`, `src/imports/routes.ts`.
  - Test: status returns counts and a sanitised error category only; preview pages with a stable order; an unreadable item is marked unreadable and the import fails only when nothing is usable.
- [x] **9.** Isolation test suite: two customers (behaviour 2, 3, 35; Verification, first bullet). Built 14 Dec 2026 (`isolation.test.ts`, 11 tests, 8 mutations caught; a guard fails the suite if an import route is added without an isolation case). Runs on a fake session; re-run against the real one when Part 0 exists. The source scan needs the api folder as the working directory (as `pnpm test` runs it).
  - Files: `src/imports/isolation.test.ts`.
  - Test: for every import route, customer B using customer A's id gets 404 with a body identical to a nonexistent id; a forged customer id is ignored; the same suite is run against any account, with no special case for the founder. Runs against the fake session now and the real one once Part 0 is done.
- [ ] **10.** [Later, not Phase 1] `PATCH` preview with `If-Match` (behaviour 8).
  - Files: `src/imports/routes.patch.test.ts`, `src/imports/routes.ts`.
  - Test: accept, reject and edit value, unit or date; stale version is 412; non-review status is 409; an edit re-validates against the task 4 schema; nothing is saved as a personal record at this point (behaviour 18).
- [ ] **11.** [Later, not Phase 1] `POST` confirm, `DELETE` cancel, repeat safety (behaviour 9, 10, 17).
  - Files: `src/imports/routes.confirm.test.ts`, `src/imports/routes.ts`.
  - Test: confirm writes only accepted items; repeating it, and 20 concurrent confirms, produce exactly one set of records; a simulated crash part-way is repaired by re-running; cancel deletes the raw input and preview but keeps confirmed records.
- [x] **12.** Log redaction and canary test (behaviour 34). Built 14 Dec 2026 (`logging.ts`, `canary.test.ts`, 16 tests; `app.ts` logger config). Red first: the real request path leaked a canary placed in a path segment. Request logs now carry the method and the matched route pattern only; errors log class name, status and category, never message or stack. Import ids are no longer in logs (use `requestId`). The monitoring vendor is [TBC]; its body capture must be disabled there, which this code cannot enforce. The canary covers create, read and forced failures; patch and confirm join it when tasks 10 and 11 are built.
  - Files: `src/logging.ts`, `src/imports/canary.test.ts`, `src/index.ts` (logger config).
  - Test: a canary string planted in a synthetic document appears in no log line, error trace or captured monitoring output across create, patch, confirm and a forced failure.
- [x] **Phase 1 review (14 Dec 2026; fresh reviewer; 265 tests): no blocking finding.** Fixed after it (274 tests): item 1, a failure after the import is created (a store error, or an extractor that never answers) left it in CREATED or PROCESSING and blocked the customer with 409, with nothing in Phase 1 able to clear it; now any such failure ends it as FAILED `processing_error`, the extractor has a timeout (`EXTRACT_TIMEOUT_MS`, [TBC] placeholder, failure `extraction_timeout`), and the client still gets the shared 500 with no leak; item 4, a test that a whitespace-only text is 400 with no extractor call. Three mutations (whitespace check, mark-failed, timeout) are caught by `routes.failure.test.ts`. Advisories 2, 3 and 5 moved to Later.
- [ ] **13.** [Later, not Phase 1] Audit events with ids and categories only (behaviour 32).
  - Files: `src/imports/audit.ts`, `src/imports/audit.test.ts`.
  - Test: consent, confirm, delete and access each write one event; no event contains text, values or tokens.

### Part C: extraction and customer rights

- [ ] **14.** Extraction pipeline with a fake extractor (behaviour 21, 22, 23, 24, 25).
  - Files: `src/imports/extract.ts`, `src/imports/extract.test.ts`.
  - Test: the call gets redacted text inside a randomised delimiter and no customer id; prompt-injection text and invalid or oversized fake output never reach the store; one retry at most; a document naming a different person is flagged [TBC: warn or block]. The fake returns canned synthetic output.
- [ ] **15.** Retention job and data deletion (behaviour 29, 31).
  - Files: `src/imports/retention.ts`, `src/imports/retention.test.ts`, `src/imports/routes.rights.test.ts`.
  - Test: raw input and preview are removed after confirm, cancel or expiry; expiry periods are named constants marked [TBC, Legal]; delete-my-imported-records and delete-account remove every store the slice has, including staging. Export is built if the first slice includes it [TBC].
- [ ] **16.** Manual entry uses the same schema and validation (behaviour 33).
  - Files: `src/imports/manual.ts`, `src/imports/manual.test.ts`.
  - Test: a manually entered record passes the same task 4 and task 5 code paths and the same isolation suite; with consent absent, manual entry still works.

### Part D: gated by [TBC] decisions (do not start without the named decision)

- [ ] **17.** MongoDB `ImportStore` adapter. Blocked by: the store spec and the hosting decision (replica set or not).
  - Files: `src/imports/mongo-store.ts`, `src/imports/mongo-store.test.ts`; `pnpm-workspace.yaml` (driver in `catalog:`), `pnpm-lock.yaml`.
  - Test: the task 6 contract test passes unchanged against MongoDB, with unique indexes enforcing the idempotency key and the fingerprint; no database transactions are relied on (behaviour 17).
- [ ] **18.** Real provider adapter. Blocked by: AI provider choice, written terms, Legal review (behaviour 26), and a decision record in `docs/decisions/`.
  - Files: `src/imports/provider.ts`, `src/imports/provider.test.ts`, `docs/decisions/<date>-ai-provider.md`.
  - Test: contract test against the provider's documented behaviour with a recorded synthetic response; no consent means no outbound call; the outbound payload holds none of the planted identifiers; an accuracy run on synthetic documents is reported before any real use.
- [ ] **19.** Web review screen at `platforms/gym/web/app`. Blocked by: web app skeleton spec (prerequisite 4) and the frontend choice [TBC].
  - Files: web workspace only, plus its deploy workflow if it deploys.
  - Test: component tests for the four states (loading, error, review, saved), a consent gate that blocks reading until ticked, and a keyboard-only pass. The local prototype in the scratchpad is a throwaway reference, not code to copy.
- [ ] **20.** Whole-feature verification and handover.
  - Files: none new; `docs/specs/smart-profile-import.md` Verification checklist.
  - Test: `pnpm build`, `pnpm check-types`, `pnpm test`, `pnpm company:check` and gitleaks pass; the Verification bullets are ticked against named tests; an independent security review is requested; Legal review is listed as required before public launch.

### Part E: nothing lost, everything shown (proposed 14 Dec 2026; needs approval)

- [ ] **21.** Coverage of the submitted text (behaviour 38, 39).
  - Files: `src/imports/coverage.ts`, `src/imports/coverage.test.ts`.
  - Test, synthetic text: every non-empty line is matched to an item quote or returned as unmapped; text rebuilt from items plus unmapped lines contains every input line; a downgraded claim leaves its line in the unmapped list; a prompt-injection line is kept as a line, never run; an empty or one-line input works.
- [ ] **22.** Restore masked identifiers locally (behaviour 41). Changes the task 3 module.
  - Files: `src/imports/redact.ts`, `src/imports/redact.test.ts`.
  - Test: `redactForProvider` also returns a placeholder map; restoring the masked text gives back the original exactly; the map is separate from the text sent out, so the outbound text still holds none of the planted identifiers; all existing task 3 tests keep passing.
- [ ] **23.** Key registry and dashboard grouping, pure logic (behaviour 40, 42).
  - Files: `src/imports/registry.ts`, `src/imports/registry.test.ts`.
  - Test: known keys map to a domain and label; an unknown key goes to "Other information" with the customer's wording; every record appears exactly once across the sections (counts match); no empty sections; profiles shaped as diet only, labs only, mixed, and unknown keys each group correctly; nothing is specific to one customer.
- [ ] **24.** Read route that returns the grouped dashboard (behaviour 42). After task 11.
  - Files: `src/imports/routes.profile.test.ts`, `src/imports/routes.ts`.
  - Test: the sections hold exactly the confirmed records of the session owner, with a total equal to their count; another customer's data never appears (joins the task 9 isolation suite); an owner with none gets an empty result with an import prompt. The web screen that draws it is part of task 19, which must show every section and an "x of y" paging line.

### Order and parallelism

- Start: 1 to 5 (independent of each other and of Part 0), then 6. Tasks 21 to 23 are also pure logic and can start now once approved; task 22 changes task 3's module.
- Phase 1: 7, 8, 9 and 12 in order after 6; 9 can start as soon as 7 and 8 exist and is re-run after every later route. Tasks 10, 11 and 13 follow later, in order.
- 14 to 16 after 11. Part D waits for its named decision; 17 and 18 are independent of each other.

### Risks

- Building on the fake session could hide a real isolation bug: mitigated by running task 9 again once real authentication exists, which is a Part 0 gate, not optional.
- `pnpm test` is not in CI yet, so every test above is unenforced until prerequisite 2 lands.
- The first-slice assumption is the largest swing: a file-upload slice adds roughly the object storage, scanning and retention tasks omitted here.

### Open questions that block a task

- Owner (all tasks, for catalog dependencies and review); first slice (shape of tasks 7 and 15); VALIDATING state (task 1, assumed dropped); different-person document policy (task 14); limits, retention periods and attempt cap (named constants in tasks 7, 15); AI provider (task 18); hosting (task 17); under-18 users and Legal review (before any public launch, not before tasks 1 to 16).

## Later

- Wearable device information, a list of past imports, live status updates, resumable uploads, multi-file and further file types (CSV, JSON, images of handwriting).
- Undo of a completed import; a separate worker deployment; transactions.
- Smarter identifier detection, break-glass admin tooling with an approval workflow, automated backup purge, access anomaly detection, per-field encryption if deferred, a penetration test, a self-hosted model option.
- Indian-language consent notices and a Consent Manager integration (if Legal advises).
- Phase 1 advisories from the review (14 Dec 2026), not fixed: (2) `logging.ts` logs the first path segment of an unmatched path, up to 64 characters, so a client can write text into logs; log `/unmatched` instead (an existing test in `errors.test.ts` expects `/nope`). (3) `memory-store.ts` `create` with an id that already exists for the same owner overwrites the old record; a MongoDB store would reject a duplicate id, so reject it here and add a contract test. (5) `requestHash` is an unsalted SHA-256 of the text; for the Part 0 data-store review, since a short, low-entropy text could be guessed from it.
- Part B tasks outside Phase 1 (14 Dec 2026): 10 (edit the preview with `If-Match`), 11 (confirm, cancel and repeat safety; this is what writes personal records), 13 (audit events). Tasks 14 to 16 and 24 follow task 11, so they wait with it. The canary test (task 12) must be extended to patch and confirm when 10 and 11 are built.
- Part A advisories from the sixth review (14 Dec 2026), not fixed:
  - `schema.ts` `quoteContainsValue`: a string value that looks like a number is checked by plain substring, so `"120"` is accepted from `BP 1200`; a numeric `12` is accepted from `Date 12/03/2020` because any number token in the quote counts. Fix: a plain-number string must equal a value token. Low risk while the provider sends numbers as numbers.
  - `redact.ts`: `Addr: 12 Road Mumbai` is not masked (`Addr` is not a listed label). Add the label or list it in `REDACTION_LIMITS`.
  - `errors.ts`: `ApiError` message and details go to the client as written (details capped at 64 KB). Part B must never put imported text or provider output in them; add a test that fails if a route passes a raw provider response.
  - Three mutations were unverified (unit-follows-value check, `MAX_ITEMS` cap, redaction size cap): add tests that fail if those are removed.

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
