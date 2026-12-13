<div align="center">

# 🔁 ADLC: Agentic Development Life Cycle

**How work moves from idea to shipped, whether Claude Code or Codex does it.**

Six stages, one command each. **You run the commands; a stage only moves when you say so.**

</div>

```mermaid
flowchart LR
    A["Define<br/>/adlc-spec"] --> B["Plan<br/>/adlc-plan"] --> C["Build<br/>/adlc-build"] --> D["Verify<br/>/adlc-verify"] --> E["Review<br/>/adlc-review"] --> F["Ship<br/>/adlc-ship"]
```

> [!IMPORTANT]
> An agent never starts the next stage on its own.

## Stages and gates

| Stage | Command | Skill it uses | Output | Gate to leave the stage |
| --- | --- | --- | --- | --- |
| **Define** | `/adlc-spec <idea>` | spec-driven-development | `docs/specs/<slug>.md` | You approve the spec |
| **Plan** | `/adlc-plan <slug>` | spec-driven-development, api-and-interface-design | task list in the spec | You approve the tasks |
| **Build** | `/adlc-build <slug>` | test-driven-development | code and tests, one task at a time | Each task: failing test first, then passing |
| **Verify** | `/adlc-verify` | test-driven-development | pass or fail report | `pnpm build`, `pnpm check-types`, `pnpm test` all pass |
| **Review** | `/adlc-review` | code-review-and-quality, security-and-hardening | findings list | No open blocking finding |
| **Ship** | `/adlc-ship <slug>` | git-workflow-and-versioning | commit, push, deploy note | You say "commit" and "push" |

The command names carry the `adlc-` prefix so they never clash with built-in commands such as `/review`.

## Rules for every stage

1. **Stay in your stage.** No code in Define or Plan. No new scope in Build. Found something outside the spec? Add it to the spec's "Later" list instead of building it.
2. **Stop at the gate.** End each stage with what was done, what is [TBC], and the gate you are waiting on.
3. **Never invent facts.** Figures, owners, registries and clusters you cannot confirm are marked [TBC].
4. **Platform rules still apply.** Platforms never import each other; shared types go through `@sic/contracts`. A contract change belongs in the Plan.
5. **Commit and push only when asked.** This is the Ship gate, and it is never implied.
6. **Review by someone else.** The agent that wrote the code does not sign off the review. Use the other agent (Claude Code or Codex) or a fresh subagent, as in the two-agent rule in `AGENTS.md`.
7. **Skills lose to repo rules.** The vendored skills use `npm`; here it is `pnpm`.

## Where the trail lives

| Path | What it holds |
| --- | --- |
| `docs/specs/<slug>.md` | One file per piece of work, from spec through tasks. Copy `docs/specs/TEMPLATE.md`. |
| `docs/decisions/` | A short record when a choice is hard to undo. Copy `docs/decisions/TEMPLATE.md`. |

## Small changes

> [!NOTE]
> A typo or a one-line config fix does not need six stages. Skip straight to Build and Verify, and say so in the commit message. Anything that touches a contract, a deploy workflow or more than one platform uses the full cycle.

New to this? `docs/guide.md` walks through how a change starts.
