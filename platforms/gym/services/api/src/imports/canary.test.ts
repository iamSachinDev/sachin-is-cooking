import assert from "node:assert/strict";
import { test } from "node:test";
import type { InjectOptions } from "fastify";
import { buildApp } from "../app.js";
import { keepLoggableFields, serializeError, serializeRequest, serializeResponse } from "../logging.js";
import { FakeExtractor, FixedClock, SequentialIds, fakeSession } from "./fakes.js";
import { MAX_IMPORT_TEXT_CHARS } from "./limits.js";
import { createMemoryStore } from "./memory-store.js";
import type { ImportStore } from "./ports.js";

// Log redaction and canary test (spec task 12, behaviour 34). A canary string planted in a synthetic document, a
// path, a query string, a header and an Idempotency-Key must appear in no log line, even at the most verbose
// level, across create, read and forced failures. Patch and confirm join this test when tasks 10 and 11 are built.
// Monitoring: the vendor is [TBC]; request-body capture must be disabled there too, and nothing here assumes it.
// The canary is not an identifier shape, so redaction does not mask it on purpose: this proves the logger.

const CANARY = "CANARY-7f3a-lab-note-qz91";
const DOC = `Lab report (synthetic)\nMobile: 9876543210\nHb 13.5 g/dL\nNote: ${CANARY}\nWeight 80 kg`;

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
    stated({ key: "haemoglobin", value: 13.5, unit: "g/dL", quote: "Hb 13.5 g/dL" }),
    stated({ key: "weight", value: 80, unit: "kg", quote: "Weight 80 kg" }),
  ],
};

class ThrowingStore implements ImportStore {
  private readonly inner = createMemoryStore();
  constructor(private readonly on: "get" | "create") {
    this.inner.grantConsent("alice");
  }
  create: ImportStore["create"] = async (input) => {
    if (this.on === "create") throw new Error(`store failure ${CANARY}`);
    return this.inner.create(input);
  };
  get: ImportStore["get"] = async (ownerId, id) => {
    if (this.on === "get") throw new Error(`store failure ${CANARY}`);
    return this.inner.get(ownerId, id);
  };
  update: ImportStore["update"] = (...args) => this.inner.update(...args);
  getConsent: ImportStore["getConsent"] = (ownerId) => this.inner.getConsent(ownerId);
}

function harness(respond: unknown = GOOD, store?: ImportStore) {
  const lines: string[] = [];
  const bodies: string[] = [];
  const memory = createMemoryStore();
  memory.grantConsent("alice");
  const extractor = new FakeExtractor(respond);
  const app = buildApp({
    logStream: { write: (line: string) => void lines.push(line) },
    logLevel: "trace",
    imports: {
      store: store ?? memory,
      extractor,
      clock: new FixedClock(),
      ids: new SequentialIds(),
      session: fakeSession(),
    },
  });
  const send = async (opts: InjectOptions) => {
    const res = await app.inject(opts);
    bodies.push(res.body);
    return res;
  };
  return { app, lines, bodies, extractor, send };
}

const ALICE = { "x-fake-session-customer": "alice", "x-canary-header": CANARY };
const create = (payload: unknown, key = `key-${CANARY}`, url = `/api/v1/profile-imports?q=${CANARY}`) => ({
  method: "POST" as const,
  url,
  headers: { ...ALICE, "idempotency-key": key },
  payload: payload as object,
});

function assertNoCanary(h: ReturnType<typeof harness>, what: string) {
  const all = h.lines.join("\n");
  assert.ok(h.lines.length > 0, `${what}: expected some log lines`);
  assert.ok(!all.includes(CANARY), `${what}: the canary leaked into the logs:\n${h.lines.filter((l) => l.includes(CANARY)).join("\n")}`);
  for (const b of h.bodies) assert.ok(!b.includes(CANARY), `${what}: the canary leaked into a response: ${b.slice(0, 200)}`);
}

test("canary: create, status and preview leave no canary in logs or responses", async () => {
  const h = harness();
  const res = await h.send(create({ text: DOC }));
  assert.equal(res.statusCode, 202);
  const { id } = res.json();
  assert.equal((await h.send({ method: "GET", url: `/api/v1/profile-imports/${id}?q=${CANARY}`, headers: ALICE })).statusCode, 200);
  assert.equal((await h.send({ method: "GET", url: `/api/v1/profile-imports/${id}/preview?q=${CANARY}`, headers: ALICE })).statusCode, 200);
  // A path segment that is the canary (a made-up import id) is a 404, and the id is not logged.
  assert.equal((await h.send({ method: "GET", url: `/api/v1/profile-imports/${CANARY}`, headers: ALICE })).statusCode, 404);
  assertNoCanary(h, "create and read");
  // The test proves the logger, not the redactor: the phone number is masked, the canary is not.
  assert.ok(h.extractor.lastText?.includes(CANARY), "the canary reaches the extractor unmasked, on purpose");
  assert.ok(!h.extractor.lastText?.includes("9876543210"), "the phone number is masked before the extractor");
  await h.app.close();
});

test("canary: an extractor that throws an Error carrying the canary is not logged", async () => {
  const h = harness();
  h.extractor.failWith(new Error(`provider said ${CANARY}`));
  const res = await h.send(create({ text: DOC }));
  assert.equal(res.statusCode, 202);
  assert.equal(res.json().status, "FAILED");
  assertNoCanary(h, "extractor throws");
  await h.app.close();
});

test("canary: provider output containing the canary is not logged or returned", async () => {
  for (const garbage of [`${CANARY}`, { items: CANARY }, { items: [{ key: CANARY, surprise: CANARY }] }]) {
    const h = harness(garbage);
    const res = await h.send(create({ text: DOC }));
    assert.equal(res.statusCode, 202);
    const { id } = res.json();
    await h.send({ method: "GET", url: `/api/v1/profile-imports/${id}`, headers: ALICE });
    await h.send({ method: "GET", url: `/api/v1/profile-imports/${id}/preview`, headers: ALICE });
    assertNoCanary(h, `provider output ${JSON.stringify(garbage).slice(0, 30)}`);
    await h.app.close();
  }
});

test("canary: an unknown route with the canary in its path is not logged", async () => {
  const h = harness();
  const res = await h.send({ method: "GET", url: `/nope/${CANARY}?q=${CANARY}`, headers: ALICE });
  assert.equal(res.statusCode, 404);
  assertNoCanary(h, "unknown route");
  await h.app.close();
});

test("canary: a malformed JSON body containing the canary is not logged", async () => {
  const h = harness();
  const res = await h.send({
    method: "POST",
    url: "/api/v1/profile-imports",
    headers: { ...ALICE, "idempotency-key": "k1", "content-type": "application/json" },
    payload: `{"text":"${CANARY}`,
  });
  assert.equal(res.statusCode, 400);
  assertNoCanary(h, "malformed JSON");
  await h.app.close();
});

test("canary: oversize bodies containing the canary are not logged", async () => {
  const h = harness();
  const overRoute = await h.send(create({ text: `${CANARY} ${"a".repeat(MAX_IMPORT_TEXT_CHARS)}` }));
  assert.equal(overRoute.statusCode, 413);
  const overFramework = await h.send(create({ text: `${CANARY} ${"a".repeat(2_000_000)}` }, "k2"));
  assert.equal(overFramework.statusCode, 413);
  assertNoCanary(h, "oversize body");
  await h.app.close();
});

test("canary: a store that throws an Error carrying the canary is not logged", async () => {
  for (const on of ["get", "create"] as const) {
    const h = harness(GOOD, new ThrowingStore(on));
    const res = await h.send(create({ text: DOC }));
    if (on === "create") assert.equal(res.statusCode, 500);
    else {
      assert.equal(res.statusCode, 202);
      const got = await h.send({ method: "GET", url: "/api/v1/profile-imports/imp-1", headers: ALICE });
      assert.equal(got.statusCode, 500);
    }
    assertNoCanary(h, `store throws on ${on}`);
    await h.app.close();
  }
});

test("canary: a route that logs an error object, a request or a response does not leak the canary", async () => {
  const h = harness();
  h.app.get("/log-it", async (request) => {
    const err = Object.assign(new Error(`oops ${CANARY}`), { cause: new Error(CANARY), details: CANARY, statusCode: 502 });
    request.log.error({ err }, `failed: ${"x"}`);
    request.log.warn({ err: { message: CANARY, stack: CANARY } }, "plain object error");
    request.log.info({ req: request, query: request.query }, "request object");
    return { ok: true };
  });
  const res = await h.send({ method: "GET", url: `/log-it?q=${CANARY}`, headers: ALICE });
  assert.equal(res.statusCode, 200);
  assertNoCanary(h, "route logs an error object");
  await h.app.close();
});

test("canary: every log line is JSON and a request line carries only method, path, status code and a category", async () => {
  const h = harness();
  h.extractor.failWith(new Error(`provider said ${CANARY}`));
  const res = await h.send(create({ text: DOC }));
  const { id } = res.json();
  await h.send({ method: "GET", url: `/api/v1/profile-imports/${id}`, headers: ALICE });
  await h.send({ method: "GET", url: `/nope/${CANARY}`, headers: ALICE });
  const allowed = new Set(["level", "time", "pid", "hostname", "reqId", "req", "res", "responseTime", "msg", "errorName", "err"]);
  for (const line of h.lines) {
    const entry = JSON.parse(line) as Record<string, unknown>;
    for (const k of Object.keys(entry)) assert.ok(allowed.has(k), `unexpected log field ${k}: ${line}`);
    if (entry.req !== undefined) assert.deepEqual(Object.keys(entry.req as object).sort(), ["method", "path"], line);
    if (entry.res !== undefined) assert.deepEqual(Object.keys(entry.res as object), ["statusCode"], line);
    if (entry.err !== undefined) {
      for (const k of Object.keys(entry.err as object)) assert.ok(["type", "statusCode", "category"].includes(k), `err field ${k}: ${line}`);
    }
    if (typeof entry.msg === "string") assert.ok(!entry.msg.includes("provider said"), `a log message carries error text: ${line}`);
  }
  await h.app.close();
});

// ---- logging.ts serializers, on their own ----

const hostile = () => {
  const circular: Record<string, unknown> = { message: CANARY };
  circular.self = circular;
  const throwing = {
    get name(): string {
      throw new Error(CANARY);
    },
    get message(): string {
      throw new Error(CANARY);
    },
    get statusCode(): number {
      throw new Error(CANARY);
    },
    get stack(): string {
      throw new Error(CANARY);
    },
  };
  return [null, undefined, CANARY, 42, { message: CANARY }, circular, { message: 10n, stack: CANARY }, throwing, Symbol(CANARY), () => CANARY];
};

test("logging: the error serializer never emits the message, stack, cause or details", () => {
  const err = Object.assign(new Error(`oops ${CANARY}`), { cause: new Error(CANARY), details: CANARY, statusCode: 502 });
  err.stack = `stack ${CANARY}`;
  const out = serializeError(err);
  assert.deepEqual(out, { type: "Error", statusCode: 502, category: "server_error" });
  assert.ok(!JSON.stringify(out).includes(CANARY));
});

test("logging: the error serializer keeps a status code only when it is a whole number from 400 to 599", () => {
  const withStatus = (statusCode: unknown) => serializeError(Object.assign(new Error("x"), { statusCode }));
  assert.deepEqual(withStatus(404), { type: "Error", statusCode: 404, category: "client_error" });
  assert.deepEqual(withStatus(500), { type: "Error", statusCode: 500, category: "server_error" });
  for (const bad of [200, 399, 600, 400.5, "404", Number.NaN, null, undefined, 10n]) {
    assert.deepEqual(withStatus(bad), { type: "Error", category: "unhandled" }, String(bad));
  }
});

test("logging: the error serializer never throws and never leaks on a non-Error, BigInt, circular or throwing value", () => {
  for (const value of hostile()) {
    let out: unknown;
    assert.doesNotThrow(() => {
      out = serializeError(value);
    }, String(typeof value));
    assert.ok(!JSON.stringify(out).includes(CANARY), `leak for ${typeof value}`);
    assert.deepEqual(Object.keys(out as object).filter((k) => !["type", "statusCode", "category"].includes(k)), []);
  }
});

test("logging: the request serializer logs a route pattern, never the real path, query or headers", () => {
  const matched = {
    method: "GET",
    url: `/api/v1/profile-imports/${CANARY}/preview?q=${CANARY}`,
    headers: { authorization: CANARY },
    routeOptions: { url: "/api/v1/profile-imports/:importId/preview" },
  };
  assert.deepEqual(serializeRequest(matched as never), { method: "GET", path: "/api/v1/profile-imports/:importId/preview" });
});

test("logging: an unmatched path logs only its first segment, cut to 64 characters, without the query", () => {
  const unmatched = (url: string) => serializeRequest({ method: "GET", url, routeOptions: {} } as never);
  assert.deepEqual(unmatched(`/nope/${CANARY}?q=${CANARY}`), { method: "GET", path: "/nope" });
  assert.deepEqual(unmatched("/nope"), { method: "GET", path: "/nope" });
  assert.deepEqual(unmatched("/"), { method: "GET", path: "/" });
  assert.equal((serializeRequest({ method: "GET", url: `/${"a".repeat(500)}/x` } as never) as { path: string }).path.length, 65);
});

test("logging: the request and response serializers survive odd input", () => {
  for (const value of hostile()) {
    assert.doesNotThrow(() => serializeRequest(value as never));
    assert.doesNotThrow(() => serializeResponse(value as never));
    assert.ok(!JSON.stringify(serializeRequest(value as never)).includes(CANARY));
    assert.ok(!JSON.stringify(serializeResponse(value as never)).includes(CANARY));
  }
  assert.deepEqual(serializeResponse({ statusCode: 202, headers: { x: CANARY } } as never), { statusCode: 202 });
  assert.deepEqual(serializeResponse({ statusCode: "202" } as never), {});
});

test("logging: only listed fields reach a log line; any other field is dropped", () => {
  const kept = keepLoggableFields({
    req: {},
    res: {},
    err: {},
    errorName: "E",
    signal: "SIGTERM",
    importId: "imp-1",
    durationMs: 3,
    category: "x",
    query: CANARY,
    body: CANARY,
    headers: CANARY,
    text: CANARY,
    value: CANARY,
  });
  assert.deepEqual(Object.keys(kept).sort(), ["category", "durationMs", "err", "errorName", "importId", "req", "res", "signal"]);
});
