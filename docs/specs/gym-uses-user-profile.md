# Gym uses UserProfile

Status: draft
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

Filled in by `/adlc-plan`. Small and ordered; each one testable.

- [ ] 1. (to be planned)

## Later

- A real profile source shared by gym, vacation and diet, and a `Produces: UserProfile` declaration on its platform.
- Diet and vacation importing `UserProfile` (also flagged in `company/linking.md` Checks).

## Verification

- `pnpm turbo run build check-types test --filter=@sic/gym-api` passes, including new tests for statements 1 to 4.
- `curl "localhost:3000/workouts/today?userId=<demo-id>"` returns a `WorkoutSummary` that differs between two demo users with different weights (needs `pnpm dev` or the built service).
- `pnpm company:update` then `pnpm company:check` pass, and `company/linking.md` no longer lists gym's `UserProfile` as declared but not imported.
