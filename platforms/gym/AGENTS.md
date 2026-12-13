# GymIsCooking (`platforms/gym`)

Workouts and training. Part of the SachinIsCooking company; read the root `AGENTS.md` and `docs/company-context.md` first.

- Workspaces: `services/api` (`@sic/gym-api`). Add `web/` and `mobile/` here when needed.
- Produces: `WorkoutSummary` (in `@sic/contracts`), consumed by diet.
- Consumes: `UserProfile`, `TripSummary` from `@sic/contracts`.
- Never import from `platforms/diet` or `platforms/vacation`. Need data from them? Add or extend a contract in `libraries/contracts`.
- Everything for this platform lives under this folder plus `.github/workflows/deploy-gym.yml`. Remove it with `tools/scripts/remove-platform.sh gym`.
- Owner: [TBC]
