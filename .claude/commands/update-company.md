---
description: Refresh the company/ folder - run the facts script, then update the narrative by judgement
argument-hint: [platform or note]
---

Update the company folder. Focus (optional): $ARGUMENTS

1. Run `pnpm company:update` so the generated facts are current. Read `company/README.md` for the rules.
2. Read `company/platforms.md`, `company/linking.md`, and each `company/platforms/<name>.md`.
3. For each platform page, write or update the **What and why** section above the generated block: what the platform is for, who uses it, how it fits the others (use `company/linking.md`), and what state it is really in. Base it on the platform's `AGENTS.md`, its source and its tests. Say plainly if it is a placeholder.
4. Never edit inside `<!-- BEGIN GENERATED -->` ... `<!-- END GENERATED -->`. If a fact is wrong, fix its source (the platform's `AGENTS.md`, `package.json` or `libraries/contracts`) and re-run `pnpm company:update`.
5. Do not invent owners, figures or dates. Anything you cannot confirm from the repo stays [TBC]; list those for the user.
6. Act on the "Checks" section of `company/linking.md`: an import that is not declared in `AGENTS.md` should be fixed; a declared contract that nothing imports yet can stay if it is planned, and you should say so.
7. Run `pnpm company:check` and report what changed. Do not commit or push.
