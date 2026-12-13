# SachinIsCooking

One company, one Turborepo monorepo (pnpm workspaces, TypeScript). Shared instructions for Claude Code and Codex. New here? Read `docs/guide.md` first. Read `docs/company-context.md` for how platforms relate, and `.claude/skills/monorepo/SKILL.md` before adding or removing code.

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

## Company folder

- `company/` explains the whole company (start at `company/README.md`). Its facts are generated from the repo: after you add, change or remove a platform, run `pnpm company:update`; CI runs `pnpm company:check` and fails if it is stale. Never edit inside `<!-- BEGIN GENERATED -->` blocks or the generated platform table in `docs/company-context.md`; edit the source (a platform's `AGENTS.md` with its first-line purpose and `Produces:`, `Consumes:`, `Owner:` lines, its `package.json`, or `libraries/contracts`). The narrative is written only when the user runs `/update-company`.

## Secret scanning

- The repo is public: everything committed is published. Never commit secrets, `.env` files or keys.
- Install gitleaks once (`brew install gitleaks`) and enable the pre-commit hook once per clone: `git config core.hooksPath .githooks`. The hook blocks staged `.env*` (not `.env.example`), `*.pem`, `*.p12`, `*.pfx` and `client_secret*.json`, then scans the staged changes with gitleaks. It fails closed: no gitleaks, no commit.
- CI runs a `gitleaks` job over the full history on every pull request and push to `main`. It reports a count only, because the logs are public.
- Scan commands: `gitleaks git --staged --redact -v --no-banner .` (staged), `gitleaks git --redact -v --no-banner .` (history). Keep `--redact`.
- On a finding: stop, do not rewrite history, tell the maintainer. Test the hook with `tools/scripts/test-pre-commit.sh`.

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

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- When graphify-out/graph.json exists, use the graph before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. For a precise structural lookup, run a terse `file:line` command — `graphify def NAME`, `graphify callers NAME` / `graphify callees NAME` (add `--depth 3` for callers of callers), `graphify chain FROM TO`, `graphify importers FILE`, `graphify tests NAME`, or `graphify outline FILE`; `callers` already cross-checks with rg, so do not grep again to confirm. Use `graphify query "<question>"` for a broad question about how a feature spans files. Read raw files only for the lines these commands point to. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
