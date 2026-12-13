---
description: Add a service to an existing platform following the monorepo skill
argument-hint: <platform> <service-name>
---

Create a new service `$ARGUMENTS` using the `monorepo` skill.

1. Copy the shape of `platforms/gym/services/api`: `package.json`, `tsconfig.json`, `src/index.ts`, under `platforms/<platform>/services/<service-name>`.
2. Name the package `@sic/<platform>-<service-name>`, depend on `@sic/shared` with `workspace:*` and use `catalog:` for shared dev dependencies.
3. If the service needs its own deploy, extend the platform's `deploy-<platform>.yml`.
4. Run `pnpm install`, `pnpm build` and `pnpm check-types`, and report the result.
