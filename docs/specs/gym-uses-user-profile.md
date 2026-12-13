# Gym uses UserProfile

Status: planned
Slug: gym-uses-user-profile
Platforms touched: gym (`@sic/gym-api`); libraries/contracts only if the open question on a profile producer is answered that way
Date: 13 Dec 2026

## Problem

`platforms/gym/AGENTS.md` declares that gym consumes `UserProfile`, but no gym code imports it. Today `GET /workouts/today?userId=` returns the same hard-coded 45 minutes and 350 kcal for every user, so the shared contract is not used and the workout ignores who is asking. `company/linking.md` lists this as a Check ("declared but not imported"), and no platform produces `UserProfile` yet.

## Goal and non-goals

- Goal: gym imports `UserProfile` from `@sic/contracts` and uses the user's profile when building today's workout, so the response depends on the user. This is also the first real use of a contract by gym, and proves the ADLC cycle end to end on a small change.
- Not doing: a real user store or database; authentication; a profile service or any runtime call to another platform; changes to diet or vacation; changing the `WorkoutSummary` shape; container, deploy or Kubernetes changes.

## Behaviour

Assumptions, to be confirmed under Open questions:

- Gym has a placeholder profile lookup inside its own service (in memory, a few demo users), the same way `todaysWorkout` is a placeholder today. It is replaced when a real profile source exists.
- The profile only influences `caloriesBurned`; `minutes` stays as it is.

Testable statements:

1. Given a known `userId`, when `GET /workouts/today?userId=<id>` is called, then the response is a `WorkoutSummary` for that user, with `caloriesBurned` derived from that user's `UserProfile.weightKg` (formula [TBC]).
2. Given two known users with different `weightKg`, then their `caloriesBurned` values differ.
3. Given an unknown `userId`, then the response is 404 with `{ "error": "user not found" }` ([TBC] if a default profile is preferred instead).
4. Given a missing `userId`, then the response is still 400 with `{ "error": "userId is required" }` (unchanged).
5. `GET /health` is unchanged.
6. Gym source imports `UserProfile` from `@sic/contracts` and never from another platform.

Contract change: none. `UserProfile` already exists in `libraries/contracts/src/index.ts`. After this change `company/linking.md` should show gym importing `UserProfile`, so `pnpm company:update` is part of the work.

## Open questions

- [TBC] Where does the profile come from? Nothing produces `UserProfile` today (`company/linking.md` shows "Produced by: none"). Placeholder in-memory lookup inside gym (assumed), or a new contract-based call to another service later?
- [TBC] Which formula turns `weightKg` and `minutes` into `caloriesBurned`? Any figure used must be confirmed by the owner; none is assumed here.
- [TBC] Unknown user: 404 (assumed) or a default profile?
- [TBC] Who owns `UserProfile`, and which platform should eventually produce it? Owners are [TBC] across the repo.

## Tasks

Approved by the user on 13 Dec 2026 (open questions left as the assumptions above). Small and ordered; each one testable. No `@sic/contracts` change, so no task touches `libraries/`. All paths are under `platforms/gym/services/api/` (workspace `@sic/gym-api`) unless stated. Test command for tasks 1 to 4: `pnpm --filter @sic/gym-api test` (this builds first).

- [ ] 1. **Placeholder profile lookup.** Add `src/profiles.ts` with `userProfileFor(userId): UserProfile | undefined`, an in-memory map of two demo users with different `weightKg` (values are demo data, labelled as such). Imports `UserProfile` from `@sic/contracts`. Files: `src/profiles.ts`, `src/profiles.test.ts`. Test: a known id returns its profile; an unknown id returns `undefined`; the two demo users have different `weightKg`.
- [ ] 2. **Calories from a profile.** Add `src/calories.ts` with a pure `caloriesBurned(profile, minutes): number`. The formula is a single labelled placeholder (proportional to `weightKg` and `minutes`); the real formula and its coefficient are [TBC] and must be confirmed by the user before this task is built. Files: `src/calories.ts`, `src/calories.test.ts`. Test: a heavier profile burns more than a lighter one for the same minutes; the result grows with minutes; the result is a number. Tests assert these relations only, never a specific coefficient.
- [ ] 3. **Workout uses the profile.** Change `todaysWorkout` in `src/app.ts` to take a `UserProfile`, keep `minutes` at 45, and set `caloriesBurned` from task 2. Files: `src/app.ts`, `src/app.test.ts`. Test: for a demo profile the result has that profile's `id` as `userId`, `minutes` 45 and `caloriesBurned` equal to `caloriesBurned(profile, 45)`.
- [ ] 4. **Route behaviour.** In `GET /workouts/today`, look up the profile: known id returns the `WorkoutSummary` (200); unknown id returns 404 with `{ "error": "user not found" }` (same `{ error }` shape as the existing 400); missing `userId` stays 400 with `{ "error": "userId is required" }`; `/health` unchanged. Update the existing test that used `userId=u1` to use a demo id. Files: `src/app.ts`, `src/app.test.ts`. Test (via `app.inject`): 200 for a demo id, 404 for an unknown id, 400 with no `userId`, `/health` still `{ status: "ok" }`, and two demo ids return different `caloriesBurned`.
- [ ] 5. **Docs, facts and full check.** Update the route line in `platforms/gym/AGENTS.md` to mention the 404 and that gym now imports `UserProfile`; run `pnpm company:update`, so `company/linking.md` shows gym importing `UserProfile` and `company/platforms/gym.md` updates; then run the full verification. Files: `platforms/gym/AGENTS.md`, generated `company/` files. Test: `pnpm company:check` passes, `grep -rn "UserProfile" platforms/gym/services/api/src` shows the import from `@sic/contracts` only, and `pnpm build`, `pnpm check-types`, `pnpm test` all pass.

Order matters: 1 and 2 are independent pure functions, 3 depends on both, 4 depends on 3, 5 last. Task 4 is the only task that changes the public route behaviour. A caller who sent an arbitrary `userId` now gets 404 instead of a workout; diet does not call this route today, so nothing in the repo is affected.

## Later

- A real profile source shared by gym, vacation and diet, and a `Produces: UserProfile` declaration on its platform.
- Diet and vacation importing `UserProfile` (also flagged in `company/linking.md` Checks).

## Verification

- `pnpm turbo run build check-types test --filter=@sic/gym-api` passes, including new tests for statements 1 to 4.
- `curl "localhost:3000/workouts/today?userId=<demo-id>"` returns a `WorkoutSummary` that differs between two demo users with different weights (needs `pnpm dev` or the built service).
- `pnpm company:update` then `pnpm company:check` pass, and `company/linking.md` no longer lists gym's `UserProfile` as declared but not imported.
