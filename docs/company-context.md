# SachinIsCooking: company context

One company, one repo. Each product is a platform under `platforms/`. Every agent and teammate reads this file before working on any platform.

## Platforms

| Platform | Folder | Purpose | Owner |
| --- | --- | --- | --- |
| GymIsCooking | `platforms/gym` | Workouts and training | [TBC] |
| VacationIsCooking | `platforms/vacation` | Trip planning | [TBC] |
| DietIsCooking | `platforms/diet` | Nutrition and meal planning | [TBC] |

Add another with `/new-platform <name>`.

## Linking platforms

- Platforms never import each other. They share types only through `libraries/contracts` (`@sic/contracts`).
- Shared entities today: `UserProfile`, `WorkoutSummary` (gym → diet), `TripSummary` (vacation → gym, diet).
- A contract change rebuilds every platform that uses it, in the same PR, so a breaking rename fails CI before merge.
- Runtime calls between platforms go through their APIs, never shared databases or imports.

## Sharing context

- Root `AGENTS.md` (imported by `CLAUDE.md`): company-wide rules and commands.
- `docs/company-context.md` (this file): what the company is and how platforms relate.
- `platforms/<p>/AGENTS.md` (imported by that platform's `CLAUDE.md`): the platform's purpose, contracts, owner. Claude Code and Codex load the nearest one for the folder they work in.
- `.claude/skills/monorepo/`: how to add or remove platforms, services and libraries.

## Upgrades

- One lockfile (`pnpm-lock.yaml`) and one version per shared dependency, set in the `catalog:` block of `pnpm-workspace.yaml`. Change it once and every platform moves.
- `pnpm deps:outdated` shows what is behind. Dependabot opens weekly grouped PRs (`.github/dependabot.yml`).

## Deployment

- Each platform deploys on its own from `.github/workflows/deploy-<platform>.yml`, triggered only by changes to that platform, its `infra/k8s/<platform>` manifests or `libraries/`.
- Hosting model: one container image and one Kubernetes Deployment per service. Gym is the pilot (Fastify service, `Dockerfile`, `infra/k8s/gym`); vacation and diet are still placeholders and copy the pattern next.
- Pushes to `main` go to `staging`; `production` is a manual run. The workflow builds the image; pushing it and applying the manifests are placeholders: registry and cluster [TBC].

## Deleting a platform

- `tools/scripts/remove-platform.sh <platform>` shows what it would remove (dry run). Add `--yes` to apply.
- It deletes the platform folder, its deploy workflow, its `infra/k8s/<platform>` manifests and its `CODEOWNERS` lines, then reinstalls and rebuilds. Any other platform that depended on it fails the build, which tells you what to fix.
- Recover with git if the removal was committed.
