import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import Fastify, { type FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { registerErrorHandling } from "../errors.js";
import { FakeExtractor, FixedClock, SequentialIds, fakeSession } from "./fakes.js";
import { createMemoryStore } from "./memory-store.js";
import type { ImportsDeps } from "./ports.js";
import { registerImportRoutes } from "./routes.js";

// Isolation suite (spec task 9; behaviours 1, 2, 3 and 35). Every test uses the FAKE session: Part 0 has no real
// session yet, so this same suite must be re-run against the real one once it exists. All data is synthetic.
//
// The route table below is the guard: a route added under /api/v1/profile-imports without an entry here fails the
// first test, so no import route can ship without an isolation case.

const BASE = "/api/v1/profile-imports";
const SESSION = "x-fake-session-customer";
type Res = Awaited<ReturnType<FastifyInstance["inject"]>>;

const as = (owner: string): Record<string, string> => ({ [SESSION]: owner });
const TEXT_A = "Weight 80 kg";
const TEXT_B = "Weight 80 kg today";
const RESPONSE = {
  items: [
    {
      key: "weight",
      value: 80,
      unit: "kg",
      dateText: null,
      status: "stated",
      basis: "measured",
      planStatus: null,
      quote: "Weight 80 kg",
      referenceRange: null,
    },
  ],
};

function deps(owners: readonly string[]): ImportsDeps {
  const store = createMemoryStore();
  for (const owner of owners) store.grantConsent(owner);
  return {
    store,
    extractor: new FakeExtractor(RESPONSE),
    clock: new FixedClock(),
    ids: new SequentialIds(),
    session: fakeSession(),
  };
}

function setup(owners: readonly string[] = ["alice", "bob"]) {
  const d = deps(owners);
  return { app: buildApp({ imports: d }), extractor: d.extractor as FakeExtractor };
}

const create = (app: FastifyInstance, headers: Record<string, string>, key: string, text = TEXT_A, url = BASE) =>
  app.inject({ method: "POST", url, headers: { ...headers, "idempotency-key": key }, payload: { text } });
const get = (app: FastifyInstance, headers: Record<string, string>, url: string) => app.inject({ method: "GET", url, headers });

/** The body without requestId: the only field allowed to differ between two requests. */
const shape = (res: Res): Record<string, unknown> => {
  const { requestId: _ignored, ...rest } = res.json() as Record<string, unknown>;
  return rest;
};

async function idOf(app: FastifyInstance, owner: string, key = "key-a", text = TEXT_A): Promise<string> {
  const res = await create(app, as(owner), key, text);
  assert.equal(res.statusCode, 202);
  return (res.json() as { id: string }).id;
}

interface RouteCase {
  key: string;
  kind: "create" | "by-id";
  call(app: FastifyInstance, headers: Record<string, string>, id: string): Promise<Res>;
}

const ROUTES: readonly RouteCase[] = [
  { key: `POST ${BASE}`, kind: "create", call: (app, headers) => create(app, headers, "key-route") },
  { key: `GET ${BASE}/:importId`, kind: "by-id", call: (app, headers, id) => get(app, headers, `${BASE}/${id}`) },
  { key: `GET ${BASE}/:importId/preview`, kind: "by-id", call: (app, headers, id) => get(app, headers, `${BASE}/${id}/preview`) },
];
const BY_ID = ROUTES.filter((r) => r.kind === "by-id");

describe("fake session: every import route has an isolation case", () => {
  it("fake session: the route table matches the routes the app registers", async () => {
    const captured = new Set<string>();
    const app = Fastify();
    registerErrorHandling(app);
    app.addHook("onRoute", (route) => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const m of methods) {
        if (m === "HEAD" || m === "OPTIONS") continue;
        if (route.url.startsWith(BASE)) captured.add(`${m} ${route.url}`);
      }
    });
    registerImportRoutes(app, deps(["alice"]));
    await app.ready();
    assert.deepEqual([...captured].sort(), ROUTES.map((r) => r.key).sort());
    await app.close();
  });
});

describe("fake session: another customer's id is the same 404 as a missing or malformed id", () => {
  for (const route of BY_ID) {
    it(`fake session: ${route.key}`, async () => {
      const { app } = setup();
      const id = await idOf(app, "alice");
      const statusUrl = `${BASE}/${id}`;
      const before = [await get(app, as("alice"), statusUrl), await get(app, as("alice"), `${statusUrl}/preview`)].map((r) => r.body);

      const other = await route.call(app, as("bob"), id);
      const missing = await route.call(app, as("bob"), "imp-999");
      const malformed = await route.call(app, as("bob"), "not%20an%20id");
      for (const r of [other, missing, malformed]) assert.equal(r.statusCode, 404);
      assert.equal(JSON.stringify(shape(other)), JSON.stringify(shape(missing)));
      assert.equal(JSON.stringify(shape(other)), JSON.stringify(shape(malformed)));
      assert.equal(other.headers["content-type"], missing.headers["content-type"]);
      assert.equal(other.headers["content-type"], malformed.headers["content-type"]);

      // B's attempt changed nothing of A's.
      const after = [await get(app, as("alice"), statusUrl), await get(app, as("alice"), `${statusUrl}/preview`)].map((r) => r.body);
      assert.deepEqual(after, before);
      await app.close();
    });
  }

  it("fake session: create never reveals another customer's key or import", async () => {
    const { app } = setup();
    const aId = await idOf(app, "alice", "shared-key", TEXT_A);
    const aBefore = (await get(app, as("alice"), `${BASE}/${aId}`)).body;

    // The same key and body as A: a new import for B, never A's.
    const same = await create(app, as("bob"), "shared-key", TEXT_A);
    assert.equal(same.statusCode, 202);
    const bId = (same.json() as { id: string }).id;
    assert.notEqual(bId, aId);
    assert.equal((await get(app, as("bob"), `${BASE}/${bId}`)).statusCode, 200);
    assert.equal((await get(app, as("alice"), `${BASE}/${bId}`)).statusCode, 404);
    assert.equal((await get(app, as("alice"), `${BASE}/${aId}`)).body, aBefore);

    // The same key with a different body as A: B must not get the 422 that says the key exists.
    const { app: app2 } = setup();
    await idOf(app2, "alice", "shared-key", TEXT_A);
    const different = await create(app2, as("bob"), "shared-key", TEXT_B);
    assert.equal(different.statusCode, 202);
    // And B's own active import does not block A, and A's does not block B.
    assert.equal((await create(app2, as("alice"), "another-key", TEXT_B)).statusCode, 409);
    await app.close();
    await app2.close();
  });
});

describe("fake session: a forged customer id is ignored", () => {
  const forged = {
    "x-customer-id": "alice",
    "x-user-id": "alice",
    "x-owner-id": "alice",
    authorization: "Bearer alice",
    cookie: "customerId=alice",
  };

  it("fake session: forged headers never switch the owner", async () => {
    const { app } = setup();
    const aId = await idOf(app, "alice");
    const read = await get(app, { ...as("bob"), ...forged }, `${BASE}/${aId}`);
    assert.equal(read.statusCode, 404);
    const made = await create(app, { ...as("bob"), ...forged }, "key-b");
    assert.equal(made.statusCode, 202);
    const bId = (made.json() as { id: string }).id;
    assert.equal((await get(app, as("bob"), `${BASE}/${bId}`)).statusCode, 200);
    assert.equal((await get(app, as("alice"), `${BASE}/${bId}`)).statusCode, 404);
    await app.close();
  });

  it("fake session: forged query strings are not read", async () => {
    const { app } = setup();
    const aId = await idOf(app, "alice");
    const q = "customerId=alice&ownerId=alice&userId=alice";
    for (const suffix of ["", "/preview"]) {
      const res = await get(app, as("bob"), `${BASE}/${aId}${suffix}?${q}`);
      assert.equal(res.statusCode, 404);
      assert.ok(!res.body.includes(aId));
    }
    const made = await create(app, as("bob"), "key-b", TEXT_A, `${BASE}?${q}`);
    assert.equal(made.statusCode, 202);
    const bId = (made.json() as { id: string }).id;
    assert.equal((await get(app, as("alice"), `${BASE}/${bId}`)).statusCode, 404);
    await app.close();
  });

  it("fake session: a customer id in the body is rejected and never reads A's import", async () => {
    const { app } = setup();
    const aId = await idOf(app, "alice");
    for (const field of ["customerId", "ownerId", "userId"]) {
      const res = await app.inject({
        method: "POST",
        url: BASE,
        headers: { ...as("bob"), "idempotency-key": `key-${field}` },
        payload: { text: TEXT_A, [field]: "alice" },
      });
      assert.equal(res.statusCode, 400);
      assert.ok(!res.body.includes(aId));
    }
    // Nothing was created for B by those rejected calls.
    assert.equal((await create(app, as("bob"), "key-ok")).statusCode, 202);
    await app.close();
  });

  it("fake session: a path that carries an owner id is not a route", async () => {
    const { app } = setup();
    const aId = await idOf(app, "alice");
    for (const url of [`${BASE}/alice/${aId}`, `${BASE}/${aId}/../${aId}`, `/alice${BASE}/${aId}`]) {
      const res = await get(app, as("bob"), url);
      assert.equal(res.statusCode, 404);
      assert.ok(!res.body.includes(aId) && !res.body.includes('"counts"') && !res.body.includes('"items"'));
    }
    await app.close();
  });
});

describe("fake session: no session is 401 on every route", () => {
  it("fake session: a missing or empty session header gives one 401 body everywhere", async () => {
    const { app } = setup();
    const id = await idOf(app, "alice");
    const bodies = new Set<string>();
    let count = 0;
    for (const route of ROUTES) {
      for (const headers of [{}, { [SESSION]: "" }] as Record<string, string>[]) {
        for (const target of [id, "imp-999"]) {
          const res = await route.call(app, headers, target);
          assert.equal(res.statusCode, 401, `${route.key} ${JSON.stringify(headers)} ${target}`);
          bodies.add(JSON.stringify(shape(res)));
          count += 1;
        }
      }
    }
    assert.ok(count >= 12);
    assert.equal(bodies.size, 1, [...bodies].join(" | "));
    await app.close();
  });
});

describe("fake session: no account is special", () => {
  const OWNER_IDS = ["founder", "admin", "owner-0001", "root", "u_42", "Z9"];

  it("fake session: the same flow gives the same statuses and bodies for every account", async () => {
    const flows: unknown[] = [];
    for (const owner of OWNER_IDS) {
      const { app } = setup([owner, "someone-else"]);
      const first = await create(app, as(owner), "k1");
      const id = (first.json() as { id: string }).id;
      const status = await get(app, as(owner), `${BASE}/${id}`);
      const preview = await get(app, as(owner), `${BASE}/${id}/preview`);
      const other = await get(app, as("someone-else"), `${BASE}/${id}`);
      const missing = await get(app, as(owner), `${BASE}/imp-999`);
      const second = await create(app, as(owner), "k2");
      // The account under test reads another customer's import: the same 404 as a missing id, even for a name
      // that looks privileged.
      const elseMade = await create(app, as("someone-else"), "k-else");
      const elseId = (elseMade.json() as { id: string }).id;
      const foreign = await get(app, as(owner), `${BASE}/${elseId}`);
      const foreignPreview = await get(app, as(owner), `${BASE}/${elseId}/preview`);
      const all = [first, status, preview, other, missing, second, elseMade, foreign, foreignPreview];
      assert.deepEqual(all.map((r) => r.statusCode), [202, 200, 200, 404, 404, 409, 202, 404, 404]);
      assert.equal(JSON.stringify(shape(other)), JSON.stringify(shape(missing)));
      assert.equal(JSON.stringify(shape(foreign)), JSON.stringify(shape(missing)));
      assert.equal(JSON.stringify(shape(foreignPreview)), JSON.stringify(shape(missing)));
      flows.push(all.map((r) => [r.statusCode, shape(r)]));
      await app.close();
    }
    for (const flow of flows) assert.deepEqual(flow, flows[0]);
  });

  it("fake session: no source file compares an owner id to a hard-coded account", () => {
    const root = join(process.cwd(), "src");
    assert.ok(existsSync(root), `run the suite from the api folder (looked in ${root})`);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) files.push(path);
      }
    };
    walk(root);
    assert.ok(files.length >= 10, `expected to scan the source files, found ${files.length}`);
    const quoted = (id: string) => `["'\`]${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'\`]`;
    const found: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const id of OWNER_IDS) {
        const q = quoted(id);
        const conditional = new RegExp(`(?:===?|!==?|\\bcase|\\bincludes\\(|\\bhas\\(|\\bstartsWith\\(|\\bendsWith\\()\\s*${q}|${q}\\s*(?:===?|!==?)`);
        if (conditional.test(text)) found.push(`${file}: ${id}`);
      }
    }
    assert.deepEqual(found, []);
  });
});
