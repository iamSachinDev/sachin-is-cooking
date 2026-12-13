---
description: Add a new platform (project) to the company monorepo
argument-hint: <platform-name>
---

Add the platform `$ARGUMENTS` using the `monorepo` skill, copying the shape of `platforms/gym`.

1. Create `platforms/$ARGUMENTS/services/api` with `package.json` (name `@sic/$ARGUMENTS-api`, dependencies via `workspace:*` and `catalog:`), `tsconfig.json` and `src/index.ts`.
2. Create `platforms/$ARGUMENTS/AGENTS.md` (purpose, contracts, owner [TBC]) and `CLAUDE.md` containing `@AGENTS.md`.
3. Copy `.github/workflows/deploy-gym.yml` to `deploy-$ARGUMENTS.yml`, replacing `gym` paths and image names. For a hosted service, also copy gym's Fastify `src/app.ts`, `src/index.ts`, `src/app.test.ts`, its `Dockerfile` (change the `@sic/gym-api` target and the CMD path) and `infra/k8s/gym` to `infra/k8s/$ARGUMENTS`, renaming `gym-api` throughout.
4. Add a `CODEOWNERS` line. Make sure the platform's `AGENTS.md` has its purpose on the first line and `Produces:`, `Consumes:` and `Owner:` lines; the company facts are generated from it.
5. Run `pnpm install`, `pnpm build` and `pnpm check-types`, and report the result.
6. Run `pnpm company:update`: it adds the platform to `docs/company-context.md`, `company/platforms.md`, `company/linking.md` and creates `company/platforms/$ARGUMENTS.md`. Then tell the user to run `/update-company $ARGUMENTS` to write its "What and why".
