# DietIsCooking (`platforms/diet`)

Nutrition and meal planning. Part of the SachinIsCooking company; read the root `AGENTS.md` and `docs/company-context.md` first.

- Workspaces: `services/api` (`@sic/diet-api`). Add `web/` and `mobile/` here when needed.
- Produces: nothing yet.
- Consumes: `WorkoutSummary` (produced by gym), `UserProfile` and `TripSummary` through `@sic/contracts`.
- Never import from `platforms/gym` or `platforms/vacation`. Need data from them? Add or extend a contract in `libraries/contracts`.
- Everything for this platform lives under this folder plus `.github/workflows/deploy-diet.yml`. Remove it with `tools/scripts/remove-platform.sh diet`.
- Owner: [TBC]
