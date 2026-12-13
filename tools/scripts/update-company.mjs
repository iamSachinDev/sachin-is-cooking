#!/usr/bin/env node
// Rewrites the generated facts about the company from the repo itself.
//   node tools/scripts/update-company.mjs           write the files
//   node tools/scripts/update-company.mjs --check   exit 1 if any file is out of date (used by CI)
//
// Reads:  platforms/*, libraries/contracts, infra/k8s/*, .github/workflows/deploy-*.yml
// Writes: company/platforms.md, company/linking.md, the generated block of company/platforms/<p>.md,
//         and the platform table in docs/company-context.md.
// Never invents facts: anything it cannot find is written as [TBC]. No dates, so output is stable.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const check = process.argv.includes("--check");

const read = (p) => readFileSync(join(root, p), "utf8");
const exists = (p) => existsSync(join(root, p));
const subdirs = (p) =>
  exists(p)
    ? readdirSync(join(root, p), { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name !== "node_modules")
        .map((d) => d.name)
        .sort()
    : [];

function tsFiles(p) {
  const out = [];
  for (const e of readdirSync(join(root, p), { withFileTypes: true })) {
    if (["node_modules", "dist", ".turbo"].includes(e.name)) continue;
    const rel = `${p}/${e.name}`;
    if (e.isDirectory()) out.push(...tsFiles(rel));
    else if (/\.tsx?$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(rel);
  }
  return out;
}

// ---- contracts -------------------------------------------------------------------------------
function readContracts() {
  const list = [];
  let doc = "";
  for (const line of read("libraries/contracts/src/index.ts").split("\n")) {
    const d = line.match(/^\/\*\*\s*(.*?)\s*\*\/$/);
    if (d) {
      doc = d[1];
      continue;
    }
    const m = line.match(/^export (?:interface|type) (\w+)/);
    if (m) {
      list.push({ name: m[1], doc: doc || "[TBC]" });
      doc = "";
    }
  }
  return list;
}

const contracts = readContracts();
const contractNames = new Set(contracts.map((c) => c.name));

// ---- platforms -------------------------------------------------------------------------------
const typesIn = (line) =>
  line ? [...line.matchAll(/`(\w+)`/g)].map((m) => m[1]).filter((n) => contractNames.has(n)) : [];

function readPlatform(name) {
  const dir = `platforms/${name}`;
  const agents = exists(`${dir}/AGENTS.md`) ? read(`${dir}/AGENTS.md`) : "";
  const title = agents.match(/^# (.+?) \(`/m)?.[1] ?? name;
  const firstLine = agents.split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? "";
  const purpose = firstLine.split(/\. Part of/)[0].replace(/\.$/, "").trim() || "[TBC]";
  const owner = agents.match(/^- Owner: (.+)$/m)?.[1].trim() ?? "[TBC]";
  const produces = typesIn(agents.match(/^- Produces: (.+)$/m)?.[1]);
  const consumes = typesIn(agents.match(/^- Consumes: (.+)$/m)?.[1]);

  const workspaces = [];
  for (const kind of ["services", "web", "mobile"]) {
    for (const w of subdirs(`${dir}/${kind}`)) {
      const path = `${dir}/${kind}/${w}`;
      if (!exists(`${path}/package.json`)) continue;
      const pkg = JSON.parse(read(`${path}/package.json`));
      workspaces.push({
        path,
        name: pkg.name,
        hasDocker: exists(`${path}/Dockerfile`),
        hasTest: Boolean(pkg.scripts?.test),
      });
    }
  }

  const imports = new Set();
  for (const w of workspaces) {
    if (!exists(`${w.path}/src`)) continue;
    for (const f of tsFiles(`${w.path}/src`)) {
      for (const m of read(f).matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']@sic\/contracts["']/g)) {
        for (const part of m[1].split(",")) {
          const n = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
          if (n) imports.add(n);
        }
      }
    }
  }

  const k8s = exists(`infra/k8s/${name}`) ? `infra/k8s/${name}/` : null;
  const workflow = exists(`.github/workflows/deploy-${name}.yml`) ? `.github/workflows/deploy-${name}.yml` : null;
  const containerReady = workspaces.some((w) => w.hasDocker) && k8s !== null;
  const status = containerReady
    ? "Container-ready (Dockerfile, Kubernetes manifests)"
    : workspaces.length
      ? "Placeholder service"
      : "No workspace yet";

  const declared = new Set([...produces, ...consumes]);
  return {
    name, dir, title, purpose, owner, produces, consumes, workspaces, k8s, workflow, status,
    imports: [...imports].sort(),
    importedNotDeclared: [...imports].filter((n) => !declared.has(n)).sort(),
    declaredNotImported: [...declared].filter((n) => !imports.has(n)).sort(),
  };
}

const platforms = subdirs("platforms").map(readPlatform);
const code = (list) => (list.length ? list.map((x) => `\`${x}\``).join(", ") : "none");
const names = (list) => (list.length ? list.map((p) => p.title).join(", ") : "none");

// ---- outputs ---------------------------------------------------------------------------------
const outputs = new Map();
const NOTE = "<!-- GENERATED by tools/scripts/update-company.mjs. Do not edit; run `pnpm company:update`. -->";
const BEGIN = "<!-- BEGIN GENERATED -->";
const END = "<!-- END GENERATED -->";

function replaceBetween(text, begin, end, body, where) {
  const a = text.indexOf(begin);
  const b = text.indexOf(end);
  if (a === -1 || b === -1 || b < a) {
    console.error(`Missing markers ${begin} ... ${end} in ${where}`);
    process.exit(1);
  }
  return text.slice(0, a) + begin + "\n" + body + "\n" + end + text.slice(b + end.length);
}

// company/platforms.md
outputs.set(
  "company/platforms.md",
  [
    "# Platforms",
    "",
    NOTE,
    "",
    "| Platform | Folder | Purpose | Workspaces | Status | Owner |",
    "| --- | --- | --- | --- | --- | --- |",
    ...platforms.map(
      (p) =>
        `| [${p.title}](platforms/${p.name}.md) | \`${p.dir}\` | ${p.purpose} | ${code(p.workspaces.map((w) => w.name))} | ${p.status} | ${p.owner} |`,
    ),
    "",
  ].join("\n"),
);

// company/linking.md
const linkRows = contracts.map((c) => {
  const prod = platforms.filter((p) => p.produces.includes(c.name));
  const cons = platforms.filter((p) => p.consumes.includes(c.name));
  const used = platforms.filter((p) => p.imports.includes(c.name));
  return `| \`${c.name}\` | ${c.doc} | ${names(prod)} | ${names(cons)} | ${names(used)} |`;
});
const checks = platforms.flatMap((p) => [
  ...p.importedNotDeclared.map((n) => `- ${p.title}: code imports \`${n}\` but its \`AGENTS.md\` does not list it. Fix \`AGENTS.md\`.`),
  ...p.declaredNotImported.map((n) => `- ${p.title}: \`AGENTS.md\` lists \`${n}\` but no code imports it yet (planned, or stale).`),
]);
outputs.set(
  "company/linking.md",
  [
    "# How platforms link",
    "",
    NOTE,
    "",
    "Platforms never import each other. They share types only through `libraries/contracts` (`@sic/contracts`). Runtime calls between platforms go through their APIs.",
    "",
    "| Contract | What it is | Produced by | Consumed by | Imported in code by |",
    "| --- | --- | --- | --- | --- |",
    ...linkRows,
    "",
    "Produced and consumed come from each platform's `AGENTS.md`; imported comes from the code.",
    "",
    "## Checks",
    "",
    ...(checks.length ? checks : ["None."]),
    "",
  ].join("\n"),
);

// company/platforms/<name>.md: narrative is kept; only the generated block is rewritten
function platformBlock(p) {
  return [
    "Generated from the repo. Run `pnpm company:update` to refresh; write narrative outside this block.",
    "",
    "| Field | Value |",
    "| --- | --- |",
    `| Purpose | ${p.purpose} |`,
    `| Folder | \`${p.dir}\` |`,
    `| Owner | ${p.owner} |`,
    `| Status | ${p.status} |`,
    `| Workspaces | ${code(p.workspaces.map((w) => w.name))} |`,
    `| Tests | ${p.workspaces.length ? p.workspaces.map((w) => `${w.name}: ${w.hasTest ? "yes" : "no"}`).join(", ") : "none"} |`,
    `| Deploy workflow | ${p.workflow ? `\`${p.workflow}\`` : "none"} |`,
    `| Kubernetes manifests | ${p.k8s ? `\`${p.k8s}\`` : "none"} |`,
    `| Produces | ${code(p.produces)} |`,
    `| Consumes | ${code(p.consumes)} |`,
    `| Imports from \`@sic/contracts\` | ${code(p.imports)} |`,
  ].join("\n");
}

for (const p of platforms) {
  const path = `company/platforms/${p.name}.md`;
  const block = `${BEGIN}\n${platformBlock(p)}\n${END}`;
  let text;
  if (exists(path)) {
    const cur = read(path);
    text = cur.includes(BEGIN) && cur.includes(END)
      ? replaceBetween(cur, BEGIN, END, platformBlock(p), path)
      : cur.replace(/\s*$/, "\n\n") + block + "\n";
  } else {
    text = [
      `# ${p.title}`,
      "",
      "## What and why",
      "",
      "[TBC] Say in a few lines what this platform is for, who uses it and how it fits the company. Run `/update-company` to fill this in.",
      "",
      block,
      "",
    ].join("\n");
  }
  outputs.set(path, text);
}

// docs/company-context.md: the platform table
{
  const path = "docs/company-context.md";
  const body = [
    "| Platform | Folder | Purpose | Owner |",
    "| --- | --- | --- | --- |",
    ...platforms.map((p) => `| ${p.title} | \`${p.dir}\` | ${p.purpose} | ${p.owner} |`),
  ].join("\n");
  outputs.set(
    path,
    replaceBetween(read(path), "<!-- BEGIN GENERATED platforms -->", "<!-- END GENERATED platforms -->", body, path),
  );
}

// ---- write or check --------------------------------------------------------------------------
const orphans = exists("company/platforms")
  ? readdirSync(join(root, "company/platforms"))
      .filter((f) => f.endsWith(".md"))
      .map((f) => `company/platforms/${f}`)
      .filter((f) => !outputs.has(f))
  : [];

const stale = [...outputs].filter(([p, text]) => !exists(p) || read(p) !== text).map(([p]) => p);

if (check) {
  const problems = [...stale.map((p) => `out of date: ${p}`), ...orphans.map((p) => `orphan page (platform removed?): ${p}`)];
  if (problems.length) {
    console.error(problems.join("\n"));
    console.error("Run `pnpm company:update` and commit the result.");
    process.exit(1);
  }
  console.log("company/ is up to date.");
} else {
  for (const p of stale) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), outputs.get(p));
  }
  console.log(stale.length ? `Updated:\n  ${stale.join("\n  ")}` : "Nothing to update.");
  for (const o of orphans) console.warn(`Orphan page, delete it if the platform was removed: ${o}`);
}
