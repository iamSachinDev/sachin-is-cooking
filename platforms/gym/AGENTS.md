# GymIsCooking (`platforms/gym`)

Workouts and training. Part of the SachinIsCooking company; read the root `AGENTS.md` and `docs/company-context.md` first.

- Workspaces: `services/api` (`@sic/gym-api`). Add `web/` and `mobile/` here when needed.
- Other platforms do not exist yet. When one needs gym data, add a shared contract in `libraries/contracts` (create it then); never import across platforms.
- Everything for this platform lives under this folder plus `.github/workflows/deploy-gym.yml`. Remove it with `tools/scripts/remove-platform.sh gym`.
- Owner: [TBC]
