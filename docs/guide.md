# Start here: how to work in this monorepo

For you, or any teammate or agent opening this repo for the first time. Read it once, top to bottom (about 10 minutes). It tells you where things are, how work flows, and how a spec-driven change starts.

## 1. The shape in one minute

One company, one repo. Each product is a **platform** (`platforms/gym`, `platforms/vacation`, `platforms/diet`). Platforms never import each other; they share only types, through `libraries/contracts` (`@sic/contracts`). Each platform can be built, deployed and deleted on its own.

| You want to know | Open |
| --- | --- |
| What the company is, platform by platform, and how they link | `company/README.md` |
| Rules and commands for agents and humans | `AGENTS.md` |
| How work moves from idea to shipped | `docs/adlc.md` |
| What one platform is and what it is for | `platforms/<name>/AGENTS.md` and `company/platforms/<name>.md` |
| Which shared types exist | `libraries/contracts/src/index.ts` |

## 2. Your first 15 minutes

1. Read `company/README.md`, then `company/linking.md` (who produces and consumes each contract).
2. Run the basics:
   ```sh
   pnpm install
   pnpm build
   pnpm check-types
   pnpm test
   ```
3. Open the platform you will touch: its `AGENTS.md` first, then `services/<name>/src/`.
4. If you use Graphify, install its CLI once (`uv tool install graphifyy`) and run `graphify update .`. It is optional; see `README.md`.

## 3. The rules that matter

- pnpm only. Shared dependencies use `"catalog:"`, with the version set once in `pnpm-workspace.yaml`.
- Relative imports need the `.js` extension (ESM with NodeNext).
- Need data from another platform? Do not import it. Add or extend a contract in `libraries/contracts`; that rebuilds every platform that uses it in the same pull request.
- Move code as it is before improving it.
- Commit and push only when you ask. Agents never do it on their own.
- Anything unconfirmed (owner, registry, cluster, figures) is written as [TBC], never guessed.

## 4. How a spec-driven change starts

Every real change follows six stages, and **you run each one**. The agent stops at the end of a stage and waits.

```
/adlc-spec  →  /adlc-plan  →  /adlc-build  →  /adlc-verify  →  /adlc-review  →  /adlc-ship
```

### Step 0: decide the size

- **Typo, one-line config, comment fix:** skip to build and verify, and say so in the commit message.
- **Anything else, or anything touching a contract, a deploy workflow or more than one platform:** full cycle, starting below.

### Step 1: start with one sentence

Say what you want, in plain words, as the argument of `/adlc-spec`:

```
/adlc-spec gym shows a weekly workout summary that diet can use
```

(That idea is only an illustration; use your own.) The agent then:

1. asks you the few questions that change the spec (it will not interview you for ten minutes);
2. copies `docs/specs/TEMPLATE.md` to `docs/specs/<slug>.md` and fills in the problem, goal and non-goals, behaviour, open questions and how it will be verified;
3. names the platforms touched and any `@sic/contracts` change;
4. **writes no code**, and stops.

### Step 2: read and approve the spec

Open `docs/specs/<slug>.md`. Check three things: is the problem right, is the "not doing" list honest, and can each behaviour line be tested? Fix it by editing the file or telling the agent. When you are happy, set `Status: approved` in the file (or tell the agent to). Nothing moves forward without this.

### Step 3: plan, then build

- `/adlc-plan <slug>` turns the approved spec into small ordered tasks in the same file. Any contract change comes first. You approve the task list.
- `/adlc-build <slug>` does each task test-first: a failing test, then the code that makes it pass.
- `/adlc-verify` runs `pnpm build`, `pnpm check-types` and `pnpm test` and reports the real result. Anything it could not run is listed, not called passing.
- `/adlc-review` is a review by someone other than the author (a fresh subagent, or the other agent), covering quality and security.
- `/adlc-ship` prepares the commit. It pushes only after you say "commit" and "push", as separate instructions.

### What you end up with

- a spec in `docs/specs/<slug>.md` that stays as the record of why;
- tested code and, for contract changes, every affected platform rebuilt;
- an up-to-date `company/` folder, because `/adlc-ship` runs `pnpm company:update`.

### If you get stuck

- The agent starts coding during Define or Plan: say "stay in the stage" and point it at `docs/adlc.md`.
- You found extra work mid-build: it goes under "Later" in the spec, not into the code.
- The spec is wrong halfway: go back to `/adlc-spec` and fix the spec first, then re-plan.

## 5. Adding, changing and removing platforms

- **Add:** `/new-platform <name>` copies the shape of `platforms/gym`. Run `/update-company <name>` afterwards to write its "What and why". For a new platform with real behaviour, start with `/adlc-spec` first.
- **Change:** run the full cycle above. If it changes who produces or consumes a type, update that platform's `AGENTS.md` (`Produces:` and `Consumes:` lines); the company facts come from there.
- **Remove:** `tools/scripts/remove-platform.sh <name>` is a dry run. Add `--yes` to apply. Then build, so anything that depended on it fails visibly.

## 6. Two agents, one repo

Claude Code and Codex read the same `AGENTS.md`. Work on separate branches or git worktrees, never the same working tree at once, and cross-review each other's branches before merging to `main`. The slash commands live in `.claude/commands/`; in Codex, follow the same steps from those files.

## 7. When something looks wrong

| Symptom | What to do |
| --- | --- |
| `pnpm company:check` fails (also in CI) | Run `pnpm company:update`, then commit the result |
| `company/` shows [TBC] for an owner or purpose | Fix the source: the platform's `AGENTS.md` first lines and `Owner:` line, then update |
| A new import of a contract is flagged in `company/linking.md` | Add it to the platform's `Produces:` or `Consumes:` line |
| Graphify hooks or `/graphify` misbehave | Check the CLI is installed (`graphify --version`); if not, `uv tool install graphifyy`. What the hooks do without it is untested |
| The gym container build or Kubernetes manifests | Not yet tested end to end here: it needs a Docker daemon (colima) and kubectl |
