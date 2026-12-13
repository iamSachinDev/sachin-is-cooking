<div align="center">

# 🧭 Start here

**How to approach this monorepo, and how a spec-driven change begins.**

About 10 minutes to read. After that you know where things are, how work flows, and what to type first.

</div>

> [!TIP]
> In a hurry? Read sections 1 and 4. Everything else is reference.

---

## 1. The shape in one minute

One company, one repo. Each product is a **platform** (`platforms/gym`, `platforms/vacation`, `platforms/diet`). Platforms never import each other; they share only types, through `libraries/contracts` (`@sic/contracts`). Each platform can be built, deployed and deleted on its own.

```mermaid
flowchart LR
    P[platforms/*] --> C[libraries/contracts]
    P --> S[libraries/shared]
    P -. never .-> P
```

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
4. Turn on secret scanning once per clone: `brew install gitleaks`, then `git config core.hooksPath .githooks`. The repo is public, so this matters. Details in `AGENTS.md`.
5. Optional: install Graphify once (`uv tool install graphifyy`) and run `graphify update .`. See `README.md`.

## 3. The rules that matter

| Rule | Why it exists |
| --- | --- |
| pnpm only; shared dependencies use `"catalog:"`, versions set once in `pnpm-workspace.yaml` | one version of everything |
| Relative imports need the `.js` extension (ESM with NodeNext) | the build fails without it |
| Need data from another platform? Add or extend a contract in `libraries/contracts`. Never import it | a contract change rebuilds every user in the same pull request |
| Move code as it is before improving it | keeps reviews small and safe |
| Commit and push only when you ask | agents never do it on their own |
| Anything unconfirmed (owner, registry, cluster, figures) is written as [TBC] | nothing is guessed |

## 4. How a spec-driven change starts

Every real change follows six stages, and **you run each one**. The agent stops at the end of a stage and waits.

```mermaid
flowchart LR
    A["/adlc-spec<br/>Define"] --> B["/adlc-plan<br/>Plan"] --> C["/adlc-build<br/>Build"] --> D["/adlc-verify<br/>Verify"] --> E["/adlc-review<br/>Review"] --> F["/adlc-ship<br/>Ship"]
```

### Step 0: pick the size

| Change | Path |
| --- | --- |
| Typo, one-line config, comment fix | Skip to build and verify; say so in the commit message |
| Anything else, or anything touching a contract, a deploy workflow or more than one platform | Full cycle, starting at Step 1 |

### Step 1: start with one sentence

Say what you want, in plain words, as the argument of `/adlc-spec`:

```
/adlc-spec gym shows a weekly workout summary that diet can use
```

> [!NOTE]
> That idea is only an illustration. Use your own.

The agent then:

1. asks the few questions that change the spec (no ten-minute interview);
2. copies `docs/specs/TEMPLATE.md` to `docs/specs/<slug>.md` and fills in the problem, goal and non-goals, behaviour, open questions and how it will be verified;
3. names the platforms touched and any `@sic/contracts` change;
4. **writes no code**, and stops.

### Step 2: read and approve the spec

Open `docs/specs/<slug>.md` and check three things:

- [ ] Is the problem right?
- [ ] Is the "not doing" list honest?
- [ ] Can each behaviour line be tested?

Fix it by editing the file or telling the agent. When you are happy, set `Status: approved` in the file (or tell the agent to).

> [!IMPORTANT]
> Nothing moves forward without this approval.

### Step 3: plan, build, verify, review, ship

| Stage | You type | What happens |
| --- | --- | --- |
| Plan | `/adlc-plan <slug>` | The approved spec becomes small ordered tasks in the same file. Any contract change comes first. You approve the list. |
| Build | `/adlc-build <slug>` | Each task test-first: a failing test, then the code that makes it pass. |
| Verify | `/adlc-verify` | Runs `pnpm build`, `pnpm check-types` and `pnpm test` and reports the real result. Anything it could not run is listed, not called passing. |
| Review | `/adlc-review` | A review by someone other than the author (a fresh subagent, or the other agent): quality and security. |
| Ship | `/adlc-ship` | Prepares the commit. It pushes only after you say "commit" and "push", as separate instructions. |

### What you end up with

- a spec in `docs/specs/<slug>.md` that stays as the record of why;
- tested code and, for contract changes, every affected platform rebuilt;
- an up-to-date `company/` folder, because `/adlc-ship` runs `pnpm company:update`.

<details>
<summary><b>If you get stuck</b></summary>

- The agent starts coding during Define or Plan: say "stay in the stage" and point it at `docs/adlc.md`.
- You found extra work mid-build: it goes under "Later" in the spec, not into the code.
- The spec is wrong halfway: go back to `/adlc-spec`, fix the spec first, then re-plan.

</details>

## 5. Adding, changing and removing platforms

| Goal | How |
| --- | --- |
| Add | `/new-platform <name>` copies the shape of `platforms/gym`. Then `/update-company <name>` writes its "What and why". A platform with real behaviour starts with `/adlc-spec`. |
| Change | Run the full cycle above. If it changes who produces or consumes a type, update that platform's `AGENTS.md` (`Produces:` and `Consumes:` lines); the company facts come from there. |
| Remove | `tools/scripts/remove-platform.sh <name>` is a dry run. Add `--yes` to apply. Then build, so anything that depended on it fails visibly. |

## 6. Two agents, one repo

Claude Code and Codex read the same `AGENTS.md`. Work on separate branches or git worktrees, never the same working tree at once, and cross-review each other's branches before merging to `main`. The slash commands live in `.claude/commands/`; in Codex, follow the same steps from those files.

## 7. When something looks wrong

| Symptom | What to do |
| --- | --- |
| `pnpm company:check` fails (also in CI) | Run `pnpm company:update`, then commit the result |
| `company/` shows [TBC] for an owner or purpose | Fix the source: the platform's `AGENTS.md` first lines and `Owner:` line, then update |
| A new contract import is flagged in `company/linking.md` | Add it to the platform's `Produces:` or `Consumes:` line |
| Graphify hooks or `/graphify` misbehave | Check the CLI is installed (`graphify --version`); if not, `uv tool install graphifyy`. What the hooks do without it is untested |
| A commit is blocked by the pre-commit hook | Read the message. If gitleaks is missing, `brew install gitleaks`. If it found a possible secret, stop, do not rewrite history, tell the maintainer. Details: `gitleaks git --staged --redact -v --no-banner .` |
| Gym container build or Kubernetes manifests | Not yet tested end to end here: needs a Docker daemon (colima) and kubectl |
