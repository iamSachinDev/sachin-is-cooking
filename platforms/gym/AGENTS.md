# GymIsCooking (`platforms/gym`)

Workouts and training. Part of the SachinIsCooking company; read the root `AGENTS.md` and `docs/company-context.md` first.

- Workspaces: `services/api` (`@sic/gym-api`). Add `web/` and `mobile/` here when needed.
- `services/api` is the hosting pilot: a Fastify HTTP service (`GET /health`, `GET /workouts/today?userId=`), tested with `pnpm test`, packaged by `services/api/Dockerfile` (build from the repo root) and deployed from `infra/k8s/gym/` (Deployment + Service). It listens on `PORT` (default 3000) and shuts down gracefully on SIGTERM. Other platforms copy this pattern.
- Produces: `WorkoutSummary` (in `@sic/contracts`), consumed by diet.
- Consumes: `UserProfile`, `TripSummary` from `@sic/contracts`.
- Never import from `platforms/diet` or `platforms/vacation`. Need data from them? Add or extend a contract in `libraries/contracts`.
- Everything for this platform lives under this folder plus `.github/workflows/deploy-gym.yml`. Remove it with `tools/scripts/remove-platform.sh gym`.
- Owner: [TBC]
