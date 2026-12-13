# SachinIsCooking

One company, one monorepo. Each product is a platform: **GymIsCooking**, **VacationIsCooking** and **DietIsCooking**. Built with pnpm workspaces and Turborepo (TypeScript).

## Platforms

| Platform | Folder | Package |
| --- | --- | --- |
| GymIsCooking | `platforms/gym` | `@sic/gym-api` |
| VacationIsCooking | `platforms/vacation` | `@sic/vacation-api` |
| DietIsCooking | `platforms/diet` | `@sic/diet-api` |

## Layout

```
.
├── platforms/<platform>/        # one folder per product
│   ├── services/<name>/         # backend services (web/ and mobile/ go beside it)
│   ├── AGENTS.md, CLAUDE.md     # platform context for Codex and Claude Code
├── libraries/
│   ├── contracts/               # types shared between platforms
│   ├── shared/                  # shared helpers
│   └── typescript-config/       # base tsconfig
├── docs/company-context.md      # how the company and its platforms fit together
├── tools/scripts/               # remove-platform.sh
├── infra/                       # shared infrastructure (Terraform, later)
├── .github/                     # CI, per-platform deploy workflows, Dependabot, CODEOWNERS
└── .claude/                     # shared skills and commands
```

## Getting started

Requires Node 24 and pnpm 11 (pinned in `package.json`).

```sh
pnpm install
pnpm build          # build everything, cached by Turborepo
pnpm check-types    # type-check everything
node platforms/gym/services/api/dist/index.js
```

Work on one platform and what it depends on:

```sh
pnpm turbo run build --filter=@sic/diet-api
```

## How platforms link

Platforms never import each other. They share types only through `libraries/contracts`:

- `WorkoutSummary`: produced by gym, consumed by diet
- `TripSummary`: produced by vacation, usable by gym and diet
- `UserProfile`: shared by all

Rename a field in a contract and every platform that uses it fails to build in the same PR.

## Shared context

Root `AGENTS.md` and `docs/company-context.md` hold company-wide context. Each platform has its own `AGENTS.md` (imported by `CLAUDE.md`). Claude Code and Codex load the nearest one for the folder they work in. Skills and commands live in `.claude/` (`/new-platform`, `/new-service`).

## Upgrading dependencies

One lockfile, and one version of each shared dependency in the `catalog:` block of `pnpm-workspace.yaml`. Change a version there, run `pnpm install`, then `pnpm build && pnpm check-types`. `pnpm deps:outdated` lists what is behind, and Dependabot opens weekly grouped PRs.

## Deployment

Each platform has its own workflow, `.github/workflows/deploy-<platform>.yml`, which runs only when that platform or `libraries/` changes. Pushes to `main` go to staging; production is a manual run. The deploy step is a placeholder: deploy target [TBC].

## Adding and removing platforms

- Add: `/new-platform <name>` in Claude Code, which copies the shape of `platforms/gym`.
- Remove: `tools/scripts/remove-platform.sh <name>` shows what it would delete (dry run). Add `--yes` to apply. It deletes the platform folder, its deploy workflow and its `CODEOWNERS` lines, then rebuilds so anything that depended on it fails visibly.

## Contributing

Claude Code and Codex work on separate branches or worktrees and cross-review each other's work before merging to `main`. See `AGENTS.md` for conventions.
