# GymIsCooking

## What and why

GymIsCooking is for workouts and training. Today it is the only platform with real behaviour: a Fastify service (`@sic/gym-api`) with `GET /health` and `GET /workouts/today?userId=`, three tests, a Dockerfile and Kubernetes manifests. It is the hosting pilot that vacation and diet will copy.

- **Who uses it:** [TBC]. No user or client exists in the repo yet.
- **How it fits:** it produces `WorkoutSummary`, which diet imports (the only link built today, a shared type with no runtime call). It declares `UserProfile` and `TripSummary` as consumed, but no gym code imports either yet; both are planned.
- **Real state:** the workout returned is a hard-coded placeholder (45 min, 350 kcal). Pushing the image and applying the manifests are placeholders (registry and cluster [TBC]); the Docker image and manifests have not been built or applied in this repo.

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
