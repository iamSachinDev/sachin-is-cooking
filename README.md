<div align="center">

# SachinIsCooking

**One company. One monorepo. Three products.**

Build, ship and delete each product on its own, with shared code in one place.

![Node](https://img.shields.io/badge/Node-24-339933?logo=nodedotjs&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-11-F69220?logo=pnpm&logoColor=white)
![Turborepo](https://img.shields.io/badge/Turborepo-monorepo-EF4444?logo=turborepo&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-ESM-3178C6?logo=typescript&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)
![Pilot](https://img.shields.io/badge/pilot-gym-2EA44F)
![Workflow](https://img.shields.io/badge/workflow-spec--driven-0969DA)

[Start here](docs/guide.md) · [Features](#what-this-repo-gives-you) · [Platforms](#platforms) · [Quick start](#quick-start) · [How platforms link](#how-platforms-link) · [Company folder](#company-folder) · [Life cycle](#life-cycle-adlc) · [Deployment](#deployment) · [Add or remove](#adding-and-removing-platforms)

</div>

---

Each product is a platform under `platforms/`: **GymIsCooking**, **VacationIsCooking** and **DietIsCooking**. They share code only through `libraries/`, and each can be deployed or deleted on its own. 
> [!TIP]
> **New here?** Read [`docs/guide.md`](docs/guide.md) first (about 10 minutes): how to approach the repo and how a spec-driven change starts.

| Gym | Vacation | Diet |
| :---: | :---: | :---: |
| Workouts and training | Trip planning | Nutrition and meal planning |
| **Pilot** | Placeholder | Placeholder |

## What this repo gives you

| Feature | What you get |
| --- | --- |
| One repo, many products | Three platforms under `platforms/`, each with its own service and deploy workflow; owners are [TBC] |
| Shared code, no cross-imports | `@sic/shared`, `@sic/contracts` (typed data shared between platforms) and a base `tsconfig` |
| Fast builds | Turborepo caching and affected-only builds on pull requests |
| One set of dependency versions | Single lockfile and a `catalog:` block; weekly grouped Dependabot PRs |
| Independent deploys | `deploy-<platform>.yml` per platform: staging on push to `main`, production by manual run (push and apply steps are placeholders) |
| Container pilot | Gym ships a Fastify service, a pruned multi-stage `Dockerfile` and Kubernetes manifests |
| Self-updating company docs | `pnpm company:update` regenerates `company/`; CI fails if facts are stale |
| Spec-driven life cycle | Six `/adlc-*` commands, each gated by your approval |
| Scaffolding and removal | `/new-platform`, `/new-service` and `tools/scripts/remove-platform.sh` |
| Agent-ready | Shared `AGENTS.md` context for Claude Code and Codex, vendored engineering skills, a Graphify knowledge graph and a `readme-updater` agent |

## Platforms

| Platform | Folder | Package | Status |
| --- | --- | --- | --- |
| GymIsCooking | `platforms/gym` | `@sic/gym-api` | **Pilot:** Fastify service, Dockerfile, k8s manifests, tests |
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
| `pnpm company:update` | Regenerate the facts in `company/` and `docs/company-context.md` |
| `pnpm company:check` | Fail if those facts are stale (CI runs this) |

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
├── company/                     # the company in one folder: facts generated, narrative by /update-company
│   ├── README.md, platforms.md, linking.md
│   └── platforms/<name>.md      # one page per platform
├── docs/
│   ├── guide.md                 # Start here: how to approach the repo and start a spec-driven change
│   ├── company-context.md       # how the company and its platforms fit together (platform table is generated)
│   ├── adlc.md                  # Agentic Development Life Cycle
│   ├── specs/                   # one spec per piece of work (TEMPLATE.md)
│   └── decisions/               # records of hard-to-undo choices (TEMPLATE.md)
├── tools/                       # README.md; scripts/ has remove-platform.sh, update-company.mjs (generators/ is empty for now)
├── infra/                       # README.md; k8s/gym/ has the only manifests so far (Terraform and shared infra later)
├── .github/                     # ci.yml, deploy-<platform>.yml, Dependabot, CODEOWNERS
├── .claude/
│   ├── agents/                  # readme-updater subagent
│   ├── commands/                # /new-platform, /new-service, /update-company, six /adlc-* commands
│   ├── skills/                  # monorepo (ours), graphify, and six vendored engineering skills
│   └── settings.json            # graphify hooks
├── .codex/                      # graphify skill and hook for Codex
└── .graphifyignore              # keeps vendored skills out of the graph (graphify-out/ is gitignored)
```

## How platforms link

Platforms never import each other. They share types only through `libraries/contracts` (`@sic/contracts`).

```mermaid
flowchart LR
    gym[GymIsCooking] -- WorkoutSummary --> diet[DietIsCooking]
    vacation[VacationIsCooking] -. "TripSummary (planned)" .-> gym
    vacation -. "TripSummary (planned)" .-> diet
    classDef live fill:#e6f4ea,stroke:#2ea44f,color:#111
    classDef stub fill:#f3f4f6,stroke:#9ca3af,color:#111
    class gym live
    class diet,vacation stub
    linkStyle 0 stroke:#2ea44f,stroke-width:3px
```

> [!NOTE]
> Solid arrow means built, dotted means planned.

Only one link is real today: gym produces `WorkoutSummary` and diet imports it. That is a shared type only; no runtime call between platforms exists yet. Dotted arrows are planned. Vacation declares `TripSummary` but nothing consumes it yet, and `UserProfile` is planned to be shared by all three: each platform's `AGENTS.md` lists it, but no code imports it (`company/linking.md` lists these under Checks). Rename a field in a contract and every platform that uses it fails to build in the same PR. Runtime calls between platforms are meant to go through their APIs, never shared databases.

## Company folder

`company/` explains the whole company; start at `company/README.md`. It holds `platforms.md`, `linking.md` (who produces and consumes each contract, with checks) and one page per platform in `company/platforms/<name>.md`.

- **Facts are generated.** `pnpm company:update` (`tools/scripts/update-company.mjs`) reads each platform's `AGENTS.md` (purpose, `Produces:`, `Consumes:`, `Owner:`), its `package.json` files and `libraries/contracts`, then rewrites the generated blocks and the platform table in `docs/company-context.md`. `/new-platform`, `remove-platform.sh` and `/adlc-ship` run it for you. CI runs `pnpm company:check` and fails the pull request if the facts are stale.
- **Narrative is on request.** `/update-company` writes each platform's "What and why". Nothing rewrites prose unattended.
- Never edit between `<!-- BEGIN GENERATED -->` and `<!-- END GENERATED -->`; fix the source instead. Anything the script cannot find shows as [TBC], for example owners.

## Shared context for agents

Root `AGENTS.md`, `docs/company-context.md` and `docs/adlc.md` hold company-wide context (`CLAUDE.md` imports all three). Each platform has its own `AGENTS.md` (imported by `CLAUDE.md`). Claude Code and Codex load the nearest one for the folder they work in.

| Kind | What is there |
| --- | --- |
| Commands | `/new-platform`, `/new-service`, `/update-company`, `/adlc-spec`, `/adlc-plan`, `/adlc-build`, `/adlc-verify`, `/adlc-review`, `/adlc-ship` |
| Skill (ours) | `monorepo`: how to add or remove platforms, services and libraries |
| Skills (vendored) | spec-driven-development, test-driven-development, code-review-and-quality, security-and-hardening, git-workflow-and-versioning, api-and-interface-design |
| Skill (graphify) | `graphify`: knowledge graph of the repo in `graphify-out/` (gitignored); hooks in `.claude/settings.json` and `.codex/hooks.json` steer searches to it |
| Agent | `readme-updater` keeps this README current |

The six vendored skills come unchanged from `addyosmani/agent-skills`; source and commit are in `.claude/skills/AGENT-SKILLS-SOURCE.md`. Do not edit them; upgrade by re-copying from a newer commit. Their examples use `npm`; in this repo use pnpm.

Graphify needs its CLI once per machine: `uv tool install graphifyy`. Then `/graphify` builds the graph and `graphify update .` refreshes it after code changes. The hooks call `graphify`, so install it before using Claude Code or Codex here.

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

> [!WARNING]
> Pushing the image and applying the manifests are placeholders. Registry and cluster: [TBC].

```sh
docker build -f platforms/gym/services/api/Dockerfile -t gym-api .   # build from the repo root
docker run --rm -p 3000:3000 gym-api
curl localhost:3000/health
```

## Adding and removing platforms

- **Add:** `/new-platform <name>` in Claude Code, which copies the shape of `platforms/gym` and runs `pnpm company:update`. Then run `/update-company <name>` to write its "What and why".
- **Remove:** `tools/scripts/remove-platform.sh <name>` shows what it would delete (dry run). Add `--yes` to apply. It deletes the platform folder, its deploy workflow, its `infra/k8s/<platform>` manifests and its `CODEOWNERS` lines and its `company/platforms/<name>.md` page, then refreshes the `company/` facts and rebuilds so anything that depended on it fails visibly.

## Contributing

Claude Code and Codex work on separate branches or worktrees and cross-review each other's work before merging to `main`. See `AGENTS.md` for conventions.
