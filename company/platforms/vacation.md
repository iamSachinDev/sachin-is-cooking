# VacationIsCooking

## What and why

VacationIsCooking is for trip planning. It is a placeholder: `@sic/vacation-api` has one function, `upcomingTrip(userId)`, that returns a hard-coded trip (destination [TBC], 10 to 17 Jan 2027), and a log line. There is no HTTP service, no tests, no Dockerfile and no Kubernetes manifests.

- **Who uses it:** [TBC].
- **How it fits:** it produces `TripSummary`, which is meant to be usable by gym and diet (for example, travel weeks). Nothing imports it yet, so this link is planned, not built. It declares `UserProfile` as consumed, also not imported yet.
- **Real state:** placeholder. Its deploy workflow exists but there is nothing to deploy beyond the stub.

<!-- BEGIN GENERATED -->
Generated from the repo. Run `pnpm company:update` to refresh; write narrative outside this block.

| Field | Value |
| --- | --- |
| Purpose | Trip planning |
| Folder | `platforms/vacation` |
| Owner | [TBC] |
| Status | Placeholder service |
| Workspaces | `@sic/vacation-api` |
| Tests | @sic/vacation-api: no |
| Deploy workflow | `.github/workflows/deploy-vacation.yml` |
| Kubernetes manifests | none |
| Produces | `TripSummary` |
| Consumes | `UserProfile` |
| Imports from `@sic/contracts` | `TripSummary` |
<!-- END GENERATED -->
