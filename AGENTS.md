# SachinIsCooking

One company, one Turborepo monorepo (pnpm workspaces, TypeScript). Shared instructions for Claude Code and Codex. Read `docs/company-context.md` for how platforms relate, and `.claude/skills/monorepo/SKILL.md` before adding or removing code.

## Layout

- `platforms/gym/`, `platforms/vacation/`, `platforms/diet/` – GymIsCooking, VacationIsCooking, DietIsCooking (each has `services/api` = `@sic/<platform>-api`). Add more with `/new-platform <name>`.
- `libraries/` – shared code: `@sic/shared`, `@sic/contracts` (types shared between platforms), `@sic/typescript-config`
- `docs/` – company context; `tools/` – scripts; `infra/` – Kubernetes manifests per platform (`infra/k8s/<platform>`) and shared infrastructure
- `.github/` – CI, per-platform deploy workflows, Dependabot, `CODEOWNERS`
- `.claude/skills/`, `.claude/commands/` – shared skills and slash commands

Workspace scope is `@sic/*`. Globs in `pnpm-workspace.yaml` name every level explicitly; do not nest packages inside packages.

## Rules

- Platforms never import each other; share through `libraries/`.
- One version of each shared dependency: use `"catalog:"` and set the version in `pnpm-workspace.yaml`.
- Everything for a platform stays in its folder plus its deploy workflow, so it can be removed with `tools/scripts/remove-platform.sh <name>`.
- Move code as it is before improving it.

## Commands

- `pnpm install` – install (pnpm only; do not use npm or yarn)
- `pnpm build` / `pnpm check-types` / `pnpm test` / `pnpm lint` / `pnpm dev` – run via Turborepo across workspaces
- `pnpm turbo run build --filter=@sic/gym-api` – one workspace and its dependencies
- `pnpm deps:outdated` – list outdated dependencies
- Add a dependency to one workspace: `pnpm --filter @sic/gym-api add <pkg>`; internal deps use `"workspace:*"`

## Conventions

- Each workspace defines its own `build`, `check-types` and `dev` scripts where relevant; the root only delegates to `turbo`.
- Build output goes to `dist/` (gitignored, cached by Turborepo).
- ESM with NodeNext: relative imports need the `.js` extension.
- Commit `pnpm-lock.yaml` with the dependency change.
- CI builds and type-checks only affected workspaces on pull requests.

## Life cycle (ADLC)

- Work follows `docs/adlc.md`: Define, Plan, Build, Verify, Review, Ship, run by the user with `/adlc-spec`, `/adlc-plan`, `/adlc-build`, `/adlc-verify`, `/adlc-review`, `/adlc-ship` (files in `.claude/commands/`; in Codex, follow the same steps from those files). Stay in the current stage and stop at its gate; never start the next stage yourself. Specs live in `docs/specs/`, decisions in `docs/decisions/`.

## Vendored skills

- `.claude/skills/` also holds six engineering skills copied from `addyosmani/agent-skills` (source and commit in `.claude/skills/AGENT-SKILLS-SOURCE.md`): spec-driven-development, test-driven-development, code-review-and-quality, security-and-hardening, git-workflow-and-versioning, api-and-interface-design. Do not edit them; upgrade by re-copying.
- Their examples use `npm`. In this repo use the pnpm commands above (`pnpm test`, `pnpm check-types`), and follow this file's rules when a skill disagrees.

## Triggers

- When the user says "update readme file", delegate to the `readme-updater` subagent (`.claude/agents/readme-updater.md`) with the Agent tool, and relay its summary. Do not edit `README.md` yourself. In Codex, follow the steps in that file directly.

## Working with two agents

- Claude Code and Codex work on separate branches or git worktrees, never the same working tree at once.
- Cross-review each other's branches before merging to `main`.
- Keep this file the single source of truth; `CLAUDE.md` only imports it.
