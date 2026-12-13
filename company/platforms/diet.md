# DietIsCooking

## What and why

DietIsCooking is for nutrition and meal planning. It is a placeholder: `@sic/diet-api` has one function, `calorieTarget(baseKcal, workout?)`, which adds a workout's calories burned to a base target, and a log line with demo data. There is no HTTP service, no tests, no Dockerfile and no Kubernetes manifests.

- **Who uses it:** [TBC].
- **How it fits:** it is the consumer in the one link built today: it imports `WorkoutSummary` from `@sic/contracts` (a shared type, produced by gym, with no runtime call). It produces nothing yet. It also declares `TripSummary` and `UserProfile` as consumed; no diet code imports either, so both are planned.
- **Real state:** placeholder with one working function on demo data.

<!-- BEGIN GENERATED -->
Generated from the repo. Run `pnpm company:update` to refresh; write narrative outside this block.

| Field | Value |
| --- | --- |
| Purpose | Nutrition and meal planning |
| Folder | `platforms/diet` |
| Owner | [TBC] |
| Status | Placeholder service |
| Workspaces | `@sic/diet-api` |
| Tests | @sic/diet-api: no |
| Deploy workflow | `.github/workflows/deploy-diet.yml` |
| Kubernetes manifests | none |
| Produces | none |
| Consumes | `WorkoutSummary`, `UserProfile`, `TripSummary` |
| Imports from `@sic/contracts` | `WorkoutSummary` |
<!-- END GENERATED -->
