<div align="center">

# 🏢 SachinIsCooking: the company in one folder

**Start here to understand the whole company.** One company, one repo; each product is a platform under `platforms/`.

</div>

> [!TIP]
> New to the repo? `docs/guide.md` says how to approach it and how a spec-driven change starts.

## What is here

| File | What it is | Who writes it |
| --- | --- | --- |
| [`platforms.md`](platforms.md) | Every platform: folder, purpose, workspaces, status, owner | Generated |
| [`linking.md`](linking.md) | Which platform produces and consumes each shared contract, with checks | Generated |
| `platforms/<name>.md` | One page per platform: a "What and why" section, then a facts block | Narrative by you (`/update-company`); facts generated |

## How it stays current

| Part | How | When |
| --- | --- | --- |
| **Facts** | `pnpm company:update` reads the repo and rewrites the generated parts | Automatically on `/new-platform`, `remove-platform.sh` and `/adlc-ship`. CI runs `pnpm company:check` and fails a pull request if facts are stale |
| **Narrative** | `/update-company` updates each platform's "What and why" and anything else that needs judgement | Only on your command; nothing rewrites prose unattended |
| **Unknowns** | Shown as [TBC]. The script never guesses | Fill the source (for example the `Owner:` line in the platform's `AGENTS.md`) and the next run picks it up |

> [!WARNING]
> Never edit between `<!-- BEGIN GENERATED -->` and `<!-- END GENERATED -->`; the next run overwrites it. Edit the source instead: the platform's `AGENTS.md`, its `package.json`, or `libraries/contracts`.

## Where the facts come from

| Fact | Source |
| --- | --- |
| Name, purpose, owner, produces, consumes | the platform's `AGENTS.md` |
| Workspaces, tests | `package.json` of each workspace under a platform's `services`, `web` or `mobile` folder |
| Contract list and meaning | `libraries/contracts/src/index.ts` |
| Contracts actually imported | imports of `@sic/contracts` in each workspace's `src/` |
| Dockerfile, Kubernetes manifests, deploy workflow | `Dockerfile`, `infra/k8s/<p>/`, `.github/workflows/deploy-<p>.yml` |

Related: `docs/company-context.md` (short summary loaded every session), `docs/adlc.md` (how work moves from idea to shipped).
