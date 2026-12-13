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
│   ├── services/<name>/         # backend services (web/ and mobile/ go beside it; none yet)
│   ├── AGENTS.md, CLAUDE.md     # platform context for Codex and Claude Code
├── libraries/
│   ├── contracts/               # types shared between platforms
│   ├── shared/                  # shared helpers
│   └── typescript-config/       # base tsconfig
├── docs/company-context.md      # how the company and its platforms fit together
├── tools/scripts/               # remove-platform.sh (tools/generators is empty for now)
├── infra/k8s/gym/               # Kubernetes manifests, gym only so far (Terraform and shared infra later)
├── .github/                     # CI, per-platform deploy workflows, Dependabot, CODEOWNERS
└── .claude/
    ├── agents/                  # readme-updater subagent
    ├── commands/                # /new-platform, /new-service
    └── skills/                  # monorepo (ours) and six vendored engineering skills
```

## Getting started

Requires Node 24 and pnpm 11 (pinned in `package.json`).

```sh
pnpm install
pnpm build          # build everything, cached by Turborepo
pnpm check-types    # type-check everything
pnpm test           # run tests (builds first); gym is the only platform with a test script today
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

Root `AGENTS.md` and `docs/company-context.md` hold company-wide context. Each platform has its own `AGENTS.md` (imported by `CLAUDE.md`). Claude Code and Codex load the nearest one for the folder they work in. Skills, commands and agents live in `.claude/`.

- Commands: `/new-platform`, `/new-service`.
- Skills: `monorepo` (how to add or remove platforms, services and libraries; ours) and six engineering skills vendored unchanged from `addyosmani/agent-skills`: spec-driven-development, test-driven-development, code-review-and-quality, security-and-hardening, git-workflow-and-versioning and api-and-interface-design. Source and commit are in `.claude/skills/AGENT-SKILLS-SOURCE.md`. Do not edit them; upgrade by re-copying from a newer commit. Their examples use `npm`; in this repo use pnpm.
- Agent: `readme-updater` (`.claude/agents/readme-updater.md`) keeps this README current. Tell Claude Code "update readme file" and it delegates to that agent. In Codex, follow the steps in the agent file.

## Upgrading dependencies

One lockfile, and one version of each shared dependency in the `catalog:` block of `pnpm-workspace.yaml`. Change a version there, run `pnpm install`, then `pnpm build && pnpm check-types`. `pnpm deps:outdated` lists what is behind, and Dependabot opens weekly grouped PRs.

## Deployment

Each platform has its own workflow, `.github/workflows/deploy-<platform>.yml`, which runs only when that platform or `libraries/` changes. Pushes to `main` go to staging; production is a manual run.

**Hosting (gym pilot).** Each service is meant to run as its own container and Kubernetes pod. Gym is the pilot: a Fastify service with `GET /health` and `GET /workouts/today?userId=`, a multi-stage `Dockerfile` that uses `turbo prune` to include only gym and its libraries, and Deployment and Service manifests in `infra/k8s/gym`. Vacation and diet copy the pattern next. Pushing the image and applying the manifests are placeholders: registry and cluster [TBC].

```sh
docker build -f platforms/gym/services/api/Dockerfile -t gym-api .   # build from the repo root
docker run --rm -p 3000:3000 gym-api
curl localhost:3000/health
```

## Adding and removing platforms

- Add: `/new-platform <name>` in Claude Code, which copies the shape of `platforms/gym`.
- Remove: `tools/scripts/remove-platform.sh <name>` shows what it would delete (dry run). Add `--yes` to apply. It deletes the platform folder, its deploy workflow, its `infra/k8s/<platform>` manifests and its `CODEOWNERS` lines, then rebuilds so anything that depended on it fails visibly.

## Contributing

Claude Code and Codex work on separate branches or worktrees and cross-review each other's work before merging to `main`. See `AGENTS.md` for conventions.
