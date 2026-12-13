# VacationIsCooking (`platforms/vacation`)

Trip planning. Part of the SachinIsCooking company; read the root `AGENTS.md` and `docs/company-context.md` first.

- Workspaces: `services/api` (`@sic/vacation-api`). Add `web/` and `mobile/` here when needed.
- Produces: `TripSummary` (in `@sic/contracts`), usable by gym and diet.
- Consumes: `UserProfile` from `@sic/contracts`.
- Never import from `platforms/gym` or `platforms/diet`. Need data from them? Add or extend a contract in `libraries/contracts`.
- Everything for this platform lives under this folder plus `.github/workflows/deploy-vacation.yml`. Remove it with `tools/scripts/remove-platform.sh vacation`.
- Owner: [TBC]
