# GymIsCooking

## What and why

[TBC] Say in a few lines what this platform is for, who uses it and how it fits the company. Run `/update-company` to fill this in.

<!-- BEGIN GENERATED -->
Generated from the repo. Run `pnpm company:update` to refresh; write narrative outside this block.

| Field | Value |
| --- | --- |
| Purpose | Workouts and training |
| Folder | `platforms/gym` |
| Owner | [TBC] |
| Status | Container-ready (Dockerfile, Kubernetes manifests) |
| Workspaces | `@sic/gym-api` |
| Tests | @sic/gym-api: yes |
| Deploy workflow | `.github/workflows/deploy-gym.yml` |
| Kubernetes manifests | `infra/k8s/gym/` |
| Produces | `WorkoutSummary` |
| Consumes | `UserProfile`, `TripSummary` |
| Imports from `@sic/contracts` | `WorkoutSummary` |
<!-- END GENERATED -->
