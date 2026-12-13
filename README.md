<div align="center">

# SachinIsCooking

**One company. One monorepo. Three products.**

![Node](https://img.shields.io/badge/Node-24-339933?logo=nodedotjs&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-11-F69220?logo=pnpm&logoColor=white)
![Turborepo](https://img.shields.io/badge/Turborepo-monorepo-EF4444?logo=turborepo&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-ESM-3178C6?logo=typescript&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)

[Platforms](#platforms) · [Quick start](#quick-start) · [How platforms link](#how-platforms-link) · [Life cycle](#life-cycle-adlc) · [Deployment](#deployment) · [Add or remove](#adding-and-removing-platforms)

</div>

---

Each product is a platform under `platforms/`: **GymIsCooking**, **VacationIsCooking** and **DietIsCooking**. They share code only through `libraries/`, and each can be deployed or deleted on its own.

## Platforms

| Platform | Folder | Package | Status |
| --- | --- | --- | --- |
| GymIsCooking | `platforms/gym` | `@sic/gym-api` | Pilot: Fastify service, Dockerfile, k8s manifests, tests |
| VacationIsCooking | `platforms/vacation` | `@sic/vacation-api` | Placeholder service |
| DietIsCooking | `platforms/diet` | `@sic/diet-api` | Placeholder service |

## Quick start

Requires Node 24 and pnpm 11 (pinned in `package.json`).

```sh
pnpm install
pnpm build          # build everything, cached by Turborepo
pnpm check-types    # type-check everything
pnpm test           # run tests (builds first); only gym has a test script today
node platforms/gym/services/api/dist/index.js
```

Work on one platform and what it depends on:

```sh
pnpm turbo run build --filter=@sic/diet-api
```

| Command | What it does |
| --- | --- |
| `pnpm dev` | Watch mode across workspaces |
| `pnpm lint` | Lint via Turborepo |
| `pnpm deps:outdated` | List outdated dependencies |

## Repo layout

```
.
├── platforms/<platform>/        # one folder per product
│   ├── services/<name>/         # backend services (web/ and mobile/ go beside it; none yet)
│   ├── AGENTS.md, CLAUDE.md     # platform context for Codex and Claude Code
├── libraries/
│   ├── contracts/               # types shared between platforms
│   ├── shared/                  # shared helpers
│   └── typescript-config/       # base tsconfig
├── docs/
│   ├── company-context.md       # how the company and its platforms fit together
│   ├── adlc.md                  # Agentic Development Life Cycle
│   ├── specs/                   # one spec per piece of work (TEMPLATE.md)
│   └── decisions/               # records of hard-to-undo choices (TEMPLATE.md)
├── tools/scripts/               # remove-platform.sh (tools/generators is empty for now)
├── infra/k8s/gym/               # Kubernetes manifests, gym only so far (Terraform and shared infra later)
├── .github/                     # CI, per-platform deploy workflows, Dependabot, CODEOWNERS
└── .claude/
    ├── agents/                  # readme-updater subagent
    ├── commands/                # /new-platform, /new-service, six /adlc-* commands
    └── skills/                  # monorepo (ours) and six vendored engineering skills
```

## How platforms link

Platforms never import each other. They share types only through `libraries/contracts` (`@sic/contracts`).

```mermaid
flowchart LR
    gym[GymIsCooking] -- WorkoutSummary --> diet[DietIsCooking]
    vacation[VacationIsCooking] -- TripSummary --> gym
    vacation -- TripSummary --> diet
```

`UserProfile` is shared by all three. Rename a field in a contract and every platform that uses it fails to build in the same PR. Runtime calls between platforms go through their APIs, never shared databases.

## Shared context for agents

Root `AGENTS.md`, `docs/company-context.md` and `docs/adlc.md` hold company-wide context (`CLAUDE.md` imports all three). Each platform has its own `AGENTS.md` (imported by `CLAUDE.md`). Claude Code and Codex load the nearest one for the folder they work in.

| Kind | What is there |
| --- | --- |
| Commands | `/new-platform`, `/new-service`, `/adlc-spec`, `/adlc-plan`, `/adlc-build`, `/adlc-verify`, `/adlc-review`, `/adlc-ship` |
| Skill (ours) | `monorepo`: how to add or remove platforms, services and libraries |
| Skills (vendored) | spec-driven-development, test-driven-development, code-review-and-quality, security-and-hardening, git-workflow-and-versioning, api-and-interface-design |
| Agent | `readme-updater` keeps this README current |

The six vendored skills come unchanged from `addyosmani/agent-skills`; source and commit are in `.claude/skills/AGENT-SKILLS-SOURCE.md`. Do not edit them; upgrade by re-copying from a newer commit. Their examples use `npm`; in this repo use pnpm.

To refresh this README, tell Claude Code "update readme file" and it delegates to `.claude/agents/readme-updater.md`. In Codex, follow the steps in that file.

## Life cycle (ADLC)

Work moves through six stages, one slash command each. You run the commands; an agent never starts the next stage on its own. Full rules are in `docs/adlc.md`.

| Stage | Command | Gate to leave the stage |
| --- | --- | --- |
| Define | `/adlc-spec <idea>` | You approve `docs/specs/<slug>.md` |
| Plan | `/adlc-plan <slug>` | You approve the task list |
| Build | `/adlc-build <slug>` | Each task: failing test first, then passing |
| Verify | `/adlc-verify` | `pnpm build`, `pnpm check-types`, `pnpm test` pass |
| Review | `/adlc-review` | No open blocking finding |
| Ship | `/adlc-ship <slug>` | You say "commit" and "push" |

Small fixes (a typo, a one-line config change) can skip to Build and Verify. Changes to a contract, a deploy workflow or more than one platform use the full cycle.

## Upgrading dependencies

One lockfile, and one version of each shared dependency in the `catalog:` block of `pnpm-workspace.yaml`.

1. Change a version in the `catalog:` block.
2. Run `pnpm install`.
3. Run `pnpm build && pnpm check-types`.

`pnpm deps:outdated` lists what is behind, and Dependabot opens weekly grouped PRs.

## Deployment

Each platform has its own workflow, `.github/workflows/deploy-<platform>.yml`, which runs only when that platform or `libraries/` changes. Pushes to `main` go to staging; production is a manual run.

**Hosting (gym pilot).** Each service is meant to run as its own container and Kubernetes pod. Gym is the pilot: a Fastify service with `GET /health` and `GET /workouts/today?userId=`, a multi-stage `Dockerfile` that uses `turbo prune` to include only gym and its libraries, and Deployment and Service manifests in `infra/k8s/gym`. Vacation and diet copy the pattern next.

> Pushing the image and applying the manifests are placeholders. Registry and cluster: [TBC].

```sh
docker build -f platforms/gym/services/api/Dockerfile -t gym-api .   # build from the repo root
docker run --rm -p 3000:3000 gym-api
curl localhost:3000/health
```

## Adding and removing platforms

- **Add:** `/new-platform <name>` in Claude Code, which copies the shape of `platforms/gym`.
- **Remove:** `tools/scripts/remove-platform.sh <name>` shows what it would delete (dry run). Add `--yes` to apply. It deletes the platform folder, its deploy workflow, its `infra/k8s/<platform>` manifests and its `CODEOWNERS` lines, then rebuilds so anything that depended on it fails visibly.

## Contributing

Claude Code and Codex work on separate branches or worktrees and cross-review each other's work before merging to `main`. See `AGENTS.md` for conventions.
