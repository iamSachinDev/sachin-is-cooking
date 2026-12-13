---
name: monorepo
description: Layout, principles and rules for the SachinIsCooking company monorepo. Use when adding or removing a platform, service, web or mobile app or shared library, deciding where code belongs, upgrading dependencies, or changing CI, deploy or ownership.
---

# SachinIsCooking monorepo

One company, one repo. Each product (GymIsCooking, later VacationIsCooking, DietIsCooking) is a platform under `platforms/`. Read `docs/company-context.md` first.

## Where things go

| Folder | What goes here |
| --- | --- |
| `platforms/<platform>/services/<name>/` | One backend service. Own `package.json`, build and start. |
| `platforms/<platform>/web/<name>/`, `mobile/<name>/` | Web and mobile apps for that platform. |
| `platforms/<platform>/AGENTS.md` + `CLAUDE.md` | Platform context: purpose, contracts, owner. |
| `libraries/<name>/` | Code shared by two or more platforms (`shared`, `typescript-config`; `contracts` when a second platform appears). |
| `docs/` | Company-level context. |
| `tools/scripts/` | Scripts, including `remove-platform.sh`. |
| `infra/` | Shared infrastructure (Terraform modules). |
| `.github/` | CI, per-platform deploy workflows, Dependabot, `CODEOWNERS`. |
| `.claude/` | Shared skills and commands: `/new-platform`, `/new-service`. |

## Principles

1. One folder per deployable; each platform builds and deploys on its own.
2. Platforms never import each other. Share types through `libraries/contracts`, runtime data through APIs.
3. One version of each shared dependency, defined in the `catalog:` block of `pnpm-workspace.yaml`; workspaces use `"catalog:"`.
4. A platform must stay removable: everything for it lives in its folder plus `deploy-<platform>.yml` and its `CODEOWNERS` lines.

## Common tasks

- Add a platform: `/new-platform <name>`. Add a service: `/new-service <platform> <name>`.
- Remove a platform: `tools/scripts/remove-platform.sh <name>` (dry run), then `--yes`.
- Upgrade a dependency everywhere: change it once in the catalog, run `pnpm install`, then `pnpm build && pnpm check-types`. `pnpm deps:outdated` lists what is behind.
- Do not nest a package inside another package; Turborepo does not support it.
