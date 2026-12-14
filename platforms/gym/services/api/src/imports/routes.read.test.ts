import assert from "node:assert/strict";
import { test } from "node:test";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { FakeExtractor, FixedClock, SequentialIds, fakeSession } from "./fakes.js";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "./limits.js";
import { createMemoryStore } from "./memory-store.js";

// Status and preview routes (spec task 8). Every test uses the fake session. All text is synthetic.

const stated = (o: Record<string, unknown>) => ({
  value: null,
  unit: null,
  dateText: null,
  status: "stated",
  basis: "measured",
  planStatus: null,
  quote: null,
  referenceRange: null,
  ...o,
});

const N = 45;
const lines = Array.from({ length: N }, (_, i) => `Reading ${i}: ${i + 1} kg`);
const TEXT = lines.join("\n");
const MANY = {
  items: lines.map((quote, i) => stated({ key: `m_${i}`, value: i + 1, unit: "kg", quote })),
};
const UNREADABLE = stated({ key: "goal", status: "not_stated", basis: null });

function setup(respond: unknown = MANY) {
  const store = createMemoryStore();
  store.grantConsent("alice");
  store.grantConsent("bob");
  const extractor = new FakeExtractor(respond);
  const app = buildApp({
    imports: { store, extractor, clock: new FixedClock(), ids: new SequentialIds(), session: fakeSession() },
  });
  return { app, store, extractor };
}

const as = (owner: string) => ({ "x-fake-session-customer": owner });

async function made(app: FastifyInstance, owner = "alice", text = TEXT, key = "key-1"): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/profile-imports",
    headers: { ...as(owner), "idempotency-key": key },
    payload: { text },
  });
  assert.equal(res.statusCode, 202);
  return res.json().id as string;
}

const get = (app: FastifyInstance, owner: string | null, url: string) =>
  app.inject({ method: "GET", url, headers: owner === null ? {} : as(owner) });

const withoutRequestId = (body: Record<string, unknown>) => {
  const { requestId: _ignored, ...rest } = body;
  return rest;
};

test("fake session: status carries the id, state, version, counts and error category only", async () => {
  const { app } = setup();
  const id = await made(app);
  const res = await get(app, "alice", `/api/v1/profile-imports/${id}`);
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.deepEqual(Object.keys(body).sort(), ["counts", "errorCategory", "id", "status", "version"]);
  assert.equal(body.id, id);
  assert.equal(body.status, "NEEDS_REVIEW");
  assert.equal(body.errorCategory, null);
  assert.deepEqual(body.counts, { items: N, readable: N, unreadable: 0, conflicts: 0, nearDuplicates: 0 });
  // No text, quote or value appears in the status body.
  assert.ok(!res.body.includes("Reading"));
  await app.close();
});

test("fake session: no session is 401 on both read routes", async () => {
  const { app } = setup();
  const id = await made(app);
  assert.equal((await get(app, null, `/api/v1/profile-imports/${id}`)).statusCode, 401);
  assert.equal((await get(app, null, `/api/v1/profile-imports/${id}/preview`)).statusCode, 401);
  await app.close();
});

test("fake session: another customer's id, a missing id and a malformed id give identical 404 bodies", async () => {
  const { app } = setup();
  const id = await made(app);
  for (const suffix of ["", "/preview"]) {
    const other = await get(app, "bob", `/api/v1/profile-imports/${id}${suffix}`);
    const missing = await get(app, "bob", `/api/v1/profile-imports/imp-999999${suffix}`);
    const malformed = await get(app, "bob", `/api/v1/profile-imports/..%2F..%2Fetc${suffix}`);
    for (const res of [other, missing, malformed]) assert.equal(res.statusCode, 404, suffix);
    assert.deepEqual(withoutRequestId(other.json()), withoutRequestId(missing.json()), suffix);
    assert.deepEqual(withoutRequestId(other.json()), withoutRequestId(malformed.json()), suffix);
  }
  // The owner still sees it.
  assert.equal((await get(app, "alice", `/api/v1/profile-imports/${id}`)).statusCode, 200);
  await app.close();
});

test("fake session: a malformed id is a 404 and never reaches the store", async () => {
  const { app, store } = setup();
  const seen: string[] = [];
  const realGet = store.get.bind(store);
  store.get = async (ownerId: string, id: string) => {
    seen.push(id);
    return realGet(ownerId, id);
  };
  for (const bad of ["..%2F..%2Fetc", "a%20b", "%7B%24ne%3A1%7D", "x".repeat(65)]) {
    assert.equal((await get(app, "alice", `/api/v1/profile-imports/${bad}`)).statusCode, 404, bad);
  }
  assert.deepEqual(seen, []);
  await app.close();
});

test("fake session: the preview pages are stable and complete, with each item's fields", async () => {
  const { app } = setup();
  const id = await made(app);
  const seen: number[] = [];
  let offset = 0;
  for (;;) {
    const res = await get(app, "alice", `/api/v1/profile-imports/${id}/preview?limit=20&offset=${offset}`);
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.deepEqual(Object.keys(body).sort(), ["items", "page"]);
    assert.deepEqual(body.page, { limit: 20, offset, total: N });
    for (const it of body.items) seen.push(it.index);
    if (body.items.length === 0) break;
    offset += 20;
  }
  assert.deepEqual(seen, Array.from({ length: N }, (_, i) => i));

  const first = (await get(app, "alice", `/api/v1/profile-imports/${id}/preview?limit=1`)).json().items[0];
  for (const f of ["index", "readable", "key", "value", "unit", "dateText", "referenceRange", "status", "basis", "planStatus", "quote", "normalised"]) {
    assert.ok(f in first, f);
  }
  assert.equal(first.key, "m_0");
  assert.equal(first.value, 1);
  assert.equal(first.readable, true);
  assert.equal(typeof first.normalised.fingerprint, "string");
  await app.close();
});

test("fake session: the default page size is DEFAULT_PAGE_SIZE and the order never changes between calls", async () => {
  const { app } = setup();
  const id = await made(app);
  const a = (await get(app, "alice", `/api/v1/profile-imports/${id}/preview`)).json();
  const b = (await get(app, "alice", `/api/v1/profile-imports/${id}/preview`)).json();
  assert.equal(a.page.limit, DEFAULT_PAGE_SIZE);
  assert.equal(a.items.length, DEFAULT_PAGE_SIZE);
  assert.deepEqual(a, b);
  await app.close();
});

test("fake session: a bad limit or offset is 400, never clamped; an offset past the end is an empty page", async () => {
  const { app } = setup();
  const id = await made(app);
  const bad = [
    "limit=0",
    `limit=${MAX_PAGE_SIZE + 1}`,
    "limit=-1",
    "limit=abc",
    "limit=1.5",
    "limit=",
    "limit=1&limit=2",
    "offset=-1",
    "offset=abc",
    "offset=1.5",
    "offset=99999999999999999999",
  ];
  for (const q of bad) {
    const res = await get(app, "alice", `/api/v1/profile-imports/${id}/preview?${q}`);
    assert.equal(res.statusCode, 400, q);
  }
  assert.equal((await get(app, "alice", `/api/v1/profile-imports/${id}/preview?limit=${MAX_PAGE_SIZE}`)).statusCode, 200);
  const past = await get(app, "alice", `/api/v1/profile-imports/${id}/preview?offset=${N + 10}`);
  assert.equal(past.statusCode, 200);
  assert.deepEqual(past.json().items, []);
  assert.equal(past.json().page.total, N);
  await app.close();
});

test("fake session: an unreadable item stays in place, marked readable false with no normalised record", async () => {
  const { app } = setup({ items: [MANY.items[0], UNREADABLE, MANY.items[1]] });
  const id = await made(app);
  const body = (await get(app, "alice", `/api/v1/profile-imports/${id}/preview`)).json();
  assert.deepEqual(body.items.map((i: { index: number }) => i.index), [0, 1, 2]);
  assert.deepEqual(body.items.map((i: { readable: boolean }) => i.readable), [true, false, true]);
  assert.equal(body.items[1].key, "goal");
  assert.equal(body.items[1].normalised, null);
  assert.equal(body.items[1].status, "not_stated");
  await app.close();
});

test("fake session: a failed import has a status but no preview (409), and the status shows the category", async () => {
  const { app } = setup({ items: [UNREADABLE] });
  const id = await made(app);
  const status = await get(app, "alice", `/api/v1/profile-imports/${id}`);
  assert.equal(status.json().status, "FAILED");
  assert.equal(status.json().errorCategory, "no_usable_items");
  const preview = await get(app, "alice", `/api/v1/profile-imports/${id}/preview`);
  assert.equal(preview.statusCode, 409);
  assert.equal(preview.json().code, "PREVIEW_NOT_READY");
  await app.close();
});

test("fake session: normalised fields and conflicts are counted for readable items", async () => {
  const dup = stated({ key: "weight", value: 80, unit: "kg", quote: "Weight 80 kg" });
  const clash = stated({ key: "weight", value: 82, unit: "kg", quote: "Weight 82 kg" });
  const { app } = setup({ items: [dup, clash] });
  const id = await made(app, "alice", "Weight 80 kg\nWeight 82 kg");
  const status = (await get(app, "alice", `/api/v1/profile-imports/${id}`)).json();
  assert.equal(status.counts.conflicts, 1);
  const preview = (await get(app, "alice", `/api/v1/profile-imports/${id}/preview`)).json();
  assert.equal(preview.items.length, 2);
  await app.close();
});
