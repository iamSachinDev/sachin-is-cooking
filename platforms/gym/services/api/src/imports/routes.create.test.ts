import assert from "node:assert/strict";
import { test } from "node:test";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { FakeExtractor, FixedClock, SequentialIds, fakeSession } from "./fakes.js";
import { MAX_IDEMPOTENCY_KEY_CHARS, MAX_IMPORT_TEXT_CHARS } from "./limits.js";
import { createMemoryStore } from "./memory-store.js";

// Create route (spec task 7). Every test uses the fake session: the real session comes with Part 0.
// All text below is synthetic.

const TEXT = "Weight 80 kg\nResting heart rate 62 bpm\nGoal: build strength";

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
const GOOD = {
  items: [
    stated({ key: "weight", value: 80, unit: "kg", quote: "Weight 80 kg" }),
    stated({ key: "resting_heart_rate", value: 62, unit: "bpm", quote: "Resting heart rate 62 bpm" }),
  ],
};
const UNREADABLE = stated({ key: "goal", status: "not_stated", basis: null });

function setup(respond: unknown | ((text: string) => unknown) = GOOD) {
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

function create(
  app: FastifyInstance,
  owner: string | null,
  payload: unknown,
  key: string | null = "key-1",
  url = "/api/v1/profile-imports",
) {
  const headers: Record<string, string> = owner === null ? {} : as(owner);
  if (key !== null) headers["idempotency-key"] = key;
  return app.inject({ method: "POST", url, headers, payload: payload as object });
}

test("fake session: create returns 202 with the id, status and version only", async () => {
  const { app } = setup();
  const res = await create(app, "alice", { text: TEXT });
  assert.equal(res.statusCode, 202);
  const body = res.json();
  assert.deepEqual(Object.keys(body).sort(), ["id", "status", "version"]);
  assert.equal(typeof body.id, "string");
  assert.equal(body.status, "NEEDS_REVIEW");
  assert.equal(typeof body.version, "number");
  await app.close();
});

test("fake session: no session is 401 and nothing is called", async () => {
  const { app, extractor } = setup();
  const res = await create(app, null, { text: TEXT });
  assert.equal(res.statusCode, 401);
  assert.equal(res.json().code, "UNAUTHENTICATED");
  assert.equal(extractor.calls, 0);
  await app.close();
});

test("fake session: a missing, empty or over-long Idempotency-Key is 400", async () => {
  const { app, extractor } = setup();
  assert.equal((await create(app, "alice", { text: TEXT }, null)).statusCode, 400);
  assert.equal((await create(app, "alice", { text: TEXT }, "")).statusCode, 400);
  assert.equal((await create(app, "alice", { text: TEXT }, "k".repeat(MAX_IDEMPOTENCY_KEY_CHARS + 1))).statusCode, 400);
  assert.equal((await create(app, "alice", { text: TEXT }, "k".repeat(MAX_IDEMPOTENCY_KEY_CHARS))).statusCode, 202);
  assert.equal(extractor.calls, 1);
  await app.close();
});

test("fake session: the same key and body returns the original import (202, same id) and the extractor ran once", async () => {
  const { app, extractor } = setup();
  const first = await create(app, "alice", { text: TEXT });
  const again = await create(app, "alice", { text: TEXT });
  assert.equal(first.statusCode, 202);
  assert.equal(again.statusCode, 202);
  assert.equal(again.json().id, first.json().id);
  assert.deepEqual(Object.keys(again.json()).sort(), ["id", "status", "version"]);
  assert.equal(extractor.calls, 1);
  await app.close();
});

test("fake session: the same key with a different body is 422", async () => {
  const { app, extractor } = setup();
  await create(app, "alice", { text: TEXT });
  const res = await create(app, "alice", { text: `${TEXT}\nExtra line 5 kg` });
  assert.equal(res.statusCode, 422);
  assert.equal(extractor.calls, 1);
  await app.close();
});

test("fake session: a second active import with a new key is 409", async () => {
  const { app, extractor } = setup();
  const first = await create(app, "alice", { text: TEXT }, "key-1");
  assert.equal(first.json().status, "NEEDS_REVIEW");
  const second = await create(app, "alice", { text: TEXT }, "key-2");
  assert.equal(second.statusCode, 409);
  assert.equal(extractor.calls, 1);
  // Another customer is not blocked by alice's import.
  assert.equal((await create(app, "bob", { text: TEXT }, "key-1")).statusCode, 202);
  await app.close();
});

test("fake session: no recorded consent is 400 and the extractor is never called", async () => {
  const { app, extractor } = setup();
  const res = await create(app, "carol", { text: TEXT });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().code, "CONSENT_REQUIRED");
  assert.equal(extractor.calls, 0);
  await app.close();
});

test("fake session: a customer id in the body is rejected and one in the query is ignored", async () => {
  const { app, extractor } = setup();
  for (const field of ["customerId", "ownerId", "userId"]) {
    const res = await create(app, "alice", { text: TEXT, [field]: "bob" });
    assert.equal(res.statusCode, 400, field);
  }
  assert.equal(extractor.calls, 0);

  const res = await create(app, "alice", { text: TEXT }, "key-q", "/api/v1/profile-imports?ownerId=bob&customerId=bob&userId=bob");
  assert.equal(res.statusCode, 202);
  const id = res.json().id as string;
  const asAlice = await app.inject({ method: "GET", url: `/api/v1/profile-imports/${id}`, headers: as("alice") });
  const asBob = await app.inject({ method: "GET", url: `/api/v1/profile-imports/${id}`, headers: as("bob") });
  assert.equal(asAlice.statusCode, 200);
  assert.equal(asBob.statusCode, 404);
  await app.close();
});

test("fake session: a missing or non-string text is 400", async () => {
  const { app, extractor } = setup();
  for (const payload of [{}, { text: 5 }, { text: null }, { text: ["a"] }, []]) {
    assert.equal((await create(app, "alice", payload, `k-${JSON.stringify(payload)}`)).statusCode, 400, JSON.stringify(payload));
  }
  assert.equal(extractor.calls, 0);
  await app.close();
});

test("fake session: text over the limit is 413 and never reaches the extractor; text at the limit is accepted", async () => {
  const { app, extractor } = setup();
  const over = await create(app, "alice", { text: "a".repeat(MAX_IMPORT_TEXT_CHARS + 1) });
  assert.equal(over.statusCode, 413);
  assert.equal(over.json().code, "PAYLOAD_TOO_LARGE");
  assert.equal(extractor.calls, 0);

  const atLimit = await create(app, "alice", { text: "a".repeat(MAX_IMPORT_TEXT_CHARS) }, "key-limit");
  assert.equal(atLimit.statusCode, 202);
  assert.equal(extractor.calls, 1);
  assert.equal(extractor.lastText?.length, MAX_IMPORT_TEXT_CHARS);
  await app.close();
});

test("fake session: the text is redacted before the extractor sees it", async () => {
  const { app, extractor } = setup();
  const text = "Name: Rahul Sharma\nMobile: 9876543210\nEmail: rahul.sharma@example.com\nWeight 80 kg";
  const res = await create(app, "alice", { text });
  assert.equal(res.statusCode, 202);
  const sent = extractor.lastText ?? "";
  assert.ok(!sent.includes("Rahul"), sent);
  assert.ok(!sent.includes("9876543210"), sent);
  assert.ok(!sent.includes("example.com"), sent);
  assert.ok(sent.includes("Weight 80 kg"), sent);
  await app.close();
});

test("fake session: an extractor that throws gives FAILED with a category and no message anywhere", async () => {
  const { app } = setup(() => {
    throw new Error("CANARY-provider-message with Rahul Sharma");
  });
  const res = await create(app, "alice", { text: TEXT });
  assert.equal(res.statusCode, 202);
  assert.equal(res.json().status, "FAILED");
  const status = await app.inject({ method: "GET", url: `/api/v1/profile-imports/${res.json().id}`, headers: as("alice") });
  assert.equal(status.json().errorCategory, "extraction_failed");
  for (const body of [res.body, status.body]) {
    assert.ok(!body.includes("CANARY"), body);
    assert.ok(!body.includes("Rahul"), body);
  }
  await app.close();
});

test("fake session: provider output with an unknown field gives FAILED with the schema category", async () => {
  const { app } = setup({ items: GOOD.items, advice: "CANARY-take-a-pill" });
  const res = await create(app, "alice", { text: TEXT });
  assert.equal(res.json().status, "FAILED");
  const status = await app.inject({ method: "GET", url: `/api/v1/profile-imports/${res.json().id}`, headers: as("alice") });
  assert.equal(status.json().errorCategory, "unknown_field");
  assert.ok(!status.body.includes("CANARY"));
  await app.close();
});

test("fake session: provider output that is not an object gives FAILED, never a 500", async () => {
  const { app } = setup("CANARY-not-json-object");
  const res = await create(app, "alice", { text: TEXT });
  assert.equal(res.statusCode, 202);
  assert.equal(res.json().status, "FAILED");
  const status = await app.inject({ method: "GET", url: `/api/v1/profile-imports/${res.json().id}`, headers: as("alice") });
  assert.equal(status.json().errorCategory, "bad_type");
  assert.ok(!status.body.includes("CANARY"));
  await app.close();
});

test("fake session: nothing readable gives FAILED with no_usable_items", async () => {
  const { app } = setup({ items: [UNREADABLE] });
  const res = await create(app, "alice", { text: TEXT });
  assert.equal(res.json().status, "FAILED");
  const status = await app.inject({ method: "GET", url: `/api/v1/profile-imports/${res.json().id}`, headers: as("alice") });
  assert.equal(status.json().errorCategory, "no_usable_items");
  await app.close();
});

test("fake session: a mix of readable and unreadable items reaches NEEDS_REVIEW", async () => {
  const { app } = setup({ items: [...GOOD.items, UNREADABLE] });
  const res = await create(app, "alice", { text: TEXT });
  assert.equal(res.json().status, "NEEDS_REVIEW");
  const status = await app.inject({ method: "GET", url: `/api/v1/profile-imports/${res.json().id}`, headers: as("alice") });
  assert.equal(status.json().counts.items, 3);
  assert.equal(status.json().counts.readable, 2);
  assert.equal(status.json().counts.unreadable, 1);
  assert.equal(status.json().errorCategory, null);
  await app.close();
});

test("fake session: an invalid JSON body is the shared 400 and nothing is called", async () => {
  const { app, extractor } = setup();
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/profile-imports",
    headers: { ...as("alice"), "idempotency-key": "k", "content-type": "application/json" },
    payload: "{not json",
  });
  assert.equal(res.statusCode, 400);
  assert.equal(extractor.calls, 0);
  await app.close();
});
