import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../app.js";
import { FakeExtractor, FixedClock, SequentialIds, fakeSession } from "./fakes.js";
import { createMemoryStore, type MemoryImportStore } from "./memory-store.js";
import type { ImportStore } from "./ports.js";

// Failure paths of the create route (seventh review, items 1 and 4). Every test uses the fake session: the real
// session comes with Part 0. All text is synthetic.

const TEXT = "Weight 80 kg\nResting heart rate 62 bpm";
const GOOD = {
  items: [
    {
      key: "weight", value: 80, unit: "kg", dateText: null, status: "stated", basis: "measured", planStatus: null,
      quote: "Weight 80 kg", referenceRange: null,
    },
  ],
};
const as = { "x-fake-session-customer": "alice" };

/** A store that behaves like the memory store, except that `update` number `throwOnUpdateNumber` throws. With
 * `failAlways` every update from that number on throws, including the best-effort one that marks an import FAILED. */
function flakyStore(inner: MemoryImportStore, opts: { throwOnUpdateNumber?: number; failAlways?: boolean }): ImportStore {
  let updates = 0;
  return {
    create: (i) => inner.create(i),
    get: (o, id) => inner.get(o, id),
    getConsent: (o) => inner.getConsent(o),
    update: async (...args) => {
      updates += 1;
      const from = opts.throwOnUpdateNumber ?? 1;
      if (opts.failAlways === true && updates >= from) throw new Error("db down SECRET-store-detail");
      if (updates === opts.throwOnUpdateNumber) throw new Error("db down SECRET-store-detail");
      return inner.update(...args);
    },
  };
}

function setup(opts: { throwOnUpdateNumber?: number; failAlways?: boolean; extractTimeoutMs?: number; respond?: unknown } = {}) {
  const inner = createMemoryStore();
  inner.grantConsent("alice");
  const extractor = new FakeExtractor(opts.respond ?? GOOD);
  const store = opts.throwOnUpdateNumber === undefined && opts.failAlways !== true ? inner : flakyStore(inner, opts);
  const app = buildApp({
    imports: {
      store, extractor, clock: new FixedClock(), ids: new SequentialIds(), session: fakeSession(),
      ...(opts.extractTimeoutMs !== undefined ? { extractTimeoutMs: opts.extractTimeoutMs } : {}),
    },
  });
  return { app, inner, extractor };
}

const post = (app: ReturnType<typeof setup>["app"], key: string, payload: unknown) =>
  app.inject({ method: "POST", url: "/api/v1/profile-imports", headers: { ...as, "idempotency-key": key }, payload: payload as object });

for (const failingUpdate of [1, 2]) {
  test(`fake session: a store failure on update ${failingUpdate} marks the import FAILED, so it cannot block the customer`, async () => {
    const { app, inner } = setup({ throwOnUpdateNumber: failingUpdate });
    const first = await post(app, "k1", { text: TEXT });
    assert.equal(first.statusCode, 500);
    assert.ok(!first.body.includes("SECRET-store-detail"), "the store's message must not reach the client");

    const stuck = await inner.get("alice", "imp-1");
    assert.equal(stuck?.status, "FAILED", "the import must not stay in CREATED or PROCESSING");
    assert.equal(stuck?.errorCategory, "processing_error");

    // A new import is allowed (no 409), and the first key replays the FAILED import.
    const second = await post(app, "k2", { text: TEXT });
    assert.equal(second.statusCode, 202);
    const replay = await post(app, "k1", { text: TEXT });
    assert.equal(replay.statusCode, 202);
    assert.equal(replay.json().status, "FAILED");
    await app.close();
  });
}

test("fake session: when the store is down for good the request still ends with the shared 500 and no leak", async () => {
  const { app } = setup({ throwOnUpdateNumber: 1, failAlways: true });
  const res = await post(app, "k1", { text: TEXT });
  assert.equal(res.statusCode, 500);
  assert.ok(!res.body.includes("SECRET-store-detail"));
  assert.deepEqual(Object.keys(res.json()).sort(), ["code", "message", "requestId", "status"]);
  await app.close();
});

test("fake session: an extractor that never answers times out and the import is FAILED extraction_timeout", async () => {
  const never = () => new Promise<unknown>(() => undefined);
  const { app, inner } = setup({ respond: never, extractTimeoutMs: 40 });
  const started = Date.now();
  const res = await post(app, "k1", { text: TEXT });
  assert.equal(res.statusCode, 202);
  assert.equal(res.json().status, "FAILED");
  assert.ok(Date.now() - started < 2000, "the request must not wait for the extractor");
  const record = await inner.get("alice", "imp-1");
  assert.equal(record?.errorCategory, "extraction_timeout");
  assert.equal(record?.preview, null);
  await app.close();
});

test("fake session: a fast extractor is not affected by the timeout and no timer is left running", async () => {
  const { app, extractor } = setup({ extractTimeoutMs: 5_000 });
  const res = await post(app, "k1", { text: TEXT });
  assert.equal(res.json().status, "NEEDS_REVIEW");
  assert.equal(extractor.calls, 1);
  await app.close();
});

for (const text of ["", "   ", "\n\t \n", "  "]) {
  test(`fake session: a text of only whitespace (${JSON.stringify(text)}) is 400 and the extractor is not called`, async () => {
    const { app, extractor } = setup();
    const res = await post(app, "k1", { text });
    assert.equal(res.statusCode, 400);
    assert.equal(extractor.calls, 0);
    await app.close();
  });
}
