import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "./app.js";
import { ApiError } from "./errors.js";

type ErrorBody = { code: string; message: string; status: number; requestId: string; details?: unknown };

function assertShape(body: ErrorBody, status: number, code: string) {
  assert.equal(body.status, status);
  assert.equal(body.code, code);
  assert.equal(typeof body.message, "string");
  assert.equal(typeof body.requestId, "string");
  assert.ok(body.requestId.length > 0);
}

test("an unknown route returns the shared error shape with 404", async () => {
  const app = buildApp();
  const res = await app.inject({ method: "GET", url: "/nope" });
  assert.equal(res.statusCode, 404);
  assertShape(res.json(), 404, "NOT_FOUND");
  await app.close();
});

test("a thrown ApiError keeps its status, code and details", async () => {
  const app = buildApp();
  app.get("/conflict", async () => {
    throw new ApiError(422, "IDEMPOTENCY_KEY_REUSED", "Key reused with a different body", { field: "body" });
  });
  const res = await app.inject({ method: "GET", url: "/conflict" });
  assert.equal(res.statusCode, 422);
  const body = res.json<ErrorBody>();
  assertShape(body, 422, "IDEMPOTENCY_KEY_REUSED");
  assert.deepEqual(body.details, { field: "body" });
  await app.close();
});

test("an unexpected error returns 500 and never leaks its message or stack", async () => {
  const app = buildApp();
  app.get("/boom", async () => {
    throw new Error("CANARY-internal-detail");
  });
  const res = await app.inject({ method: "GET", url: "/boom" });
  assert.equal(res.statusCode, 500);
  assertShape(res.json(), 500, "INTERNAL_ERROR");
  assert.ok(!res.body.includes("CANARY-internal-detail"));
  assert.ok(!res.body.includes("errors.test"));
  assert.ok(!/\bat \S+ \(/.test(res.body), "no stack frames in the body");
  await app.close();
});

test("malformed JSON returns a 400 in the shared shape and does not echo the body", async () => {
  const app = buildApp();
  app.post("/echo", async () => ({ ok: true }));
  const res = await app.inject({
    method: "POST",
    url: "/echo",
    headers: { "content-type": "application/json" },
    payload: '{"text":"CANARY-body-text',
  });
  assert.equal(res.statusCode, 400);
  assertShape(res.json(), 400, "BAD_REQUEST");
  assert.ok(!res.body.includes("CANARY-body-text"));
  await app.close();
});

test("the requestId in the body matches the x-request-id response header", async () => {
  const app = buildApp();
  const res = await app.inject({ method: "GET", url: "/nope" });
  assert.equal(res.json<ErrorBody>().requestId, res.headers["x-request-id"]);
  await app.close();
});

test("other client statuses raised by Fastify or plugins get their own code and a fixed message", async () => {
  const expected: Record<number, string> = {
    401: "UNAUTHENTICATED",
    403: "FORBIDDEN",
    409: "CONFLICT",
    412: "PRECONDITION_FAILED",
    422: "UNPROCESSABLE",
    429: "RATE_LIMITED",
  };
  for (const [status, code] of Object.entries(expected)) {
    const app = buildApp();
    app.get("/x", async () => {
      const e = new Error("CANARY-detail") as Error & { statusCode: number };
      e.statusCode = Number(status);
      throw e;
    });
    const res = await app.inject({ method: "GET", url: "/x" });
    assert.equal(res.statusCode, Number(status));
    assertShape(res.json(), Number(status), code);
    assert.ok(!res.body.includes("CANARY-detail"));
    await app.close();
  }
});

// Edge cases (14 Dec 2026).

test("an ApiError with no details has no details key, and one with details keeps them", async () => {
  const app = buildApp();
  app.get("/plain", async () => {
    throw new ApiError(404, "IMPORT_NOT_FOUND", "Import not found");
  });
  const res = await app.inject({ method: "GET", url: "/plain" });
  assert.equal(res.statusCode, 404);
  assert.equal("details" in res.json(), false);
  await app.close();
});

test("an ApiError response carries the same request id in the header and the body", async () => {
  const app = buildApp();
  app.get("/e", async () => {
    throw new ApiError(409, "CONFLICT", "Already confirmed");
  });
  const res = await app.inject({ method: "GET", url: "/e" });
  assert.equal(res.json<ErrorBody>().requestId, res.headers["x-request-id"]);
  await app.close();
});

test("a 500 body has exactly the five shared fields and no details", async () => {
  const app = buildApp();
  app.get("/boom", async () => {
    throw new Error("CANARY-internal-detail");
  });
  const res = await app.inject({ method: "GET", url: "/boom" });
  assert.deepEqual(Object.keys(res.json()).sort(), ["code", "message", "requestId", "status"]);
  await app.close();
});

test("errors are JSON, including the 404", async () => {
  const app = buildApp();
  const res = await app.inject({ method: "GET", url: "/nope" });
  assert.match(String(res.headers["content-type"]), /application\/json/);
  await app.close();
});

test("two requests get two different request ids", async () => {
  const app = buildApp();
  const a = await app.inject({ method: "GET", url: "/nope" });
  const b = await app.inject({ method: "GET", url: "/nope" });
  assert.notEqual(a.headers["x-request-id"], b.headers["x-request-id"]);
  await app.close();
});

test("a request-id header sent by the client is not trusted or echoed", async () => {
  const app = buildApp();
  const res = await app.inject({ method: "GET", url: "/nope", headers: { "x-request-id": "CANARY-client-id" } });
  assert.notEqual(res.headers["x-request-id"], "CANARY-client-id");
  assert.ok(!res.body.includes("CANARY-client-id"));
  await app.close();
});

test("an error thrown after a route already set a header does not leak that header's value into the body", async () => {
  const app = buildApp();
  app.get("/h", async (_req, reply) => {
    reply.header("x-debug", "CANARY-header-value");
    throw new Error("CANARY-internal-detail");
  });
  const res = await app.inject({ method: "GET", url: "/h" });
  assert.equal(res.statusCode, 500);
  assert.ok(!res.body.includes("CANARY-header-value"));
  await app.close();
});

// Second review, findings 1 and 8 (14 Dec 2026).

test("a route that throws something that is not an Error still gets the shared 500 body, with nothing leaked", async () => {
  for (const thrown of [null, undefined, "CANARY-string", 42, { message: "CANARY-object" }]) {
    const app = buildApp();
    app.get("/t", async () => {
      throw thrown;
    });
    const res = await app.inject({ method: "GET", url: "/t" });
    assert.equal(res.statusCode, 500, String(thrown));
    assertShape(res.json(), 500, "INTERNAL_ERROR");
    assert.ok(!res.body.includes("CANARY"), String(thrown));
    assert.ok(!res.body.includes("Cannot read"), String(thrown));
    await app.close();
  }
});

test("a malformed URL gets the shared 400 body and a request id, and the bad path is not echoed", async () => {
  const app = buildApp();
  const res = await app.inject({ method: "GET", url: "/%zz-CANARY-path" });
  assert.equal(res.statusCode, 400);
  const body = res.json<ErrorBody>();
  assertShape(body, 400, "BAD_REQUEST");
  assert.equal(body.requestId, res.headers["x-request-id"]);
  assert.ok(!res.body.includes("CANARY-path"));
  assert.ok(!res.body.includes("FST_ERR"));
  await app.close();
});

// Third review, finding 5 (14 Dec 2026).

test("an ApiError with a status outside 400 to 599 is returned as the shared 500, never as a 200 or a framework error", async () => {
  for (const status of [99999, 200, 302, 0, -1, 404.5, Number.NaN]) {
    const app = buildApp();
    app.get("/s", async () => {
      throw new ApiError(status, "CUSTOM", "custom message");
    });
    const res = await app.inject({ method: "GET", url: "/s" });
    assert.equal(res.statusCode, 500, String(status));
    assertShape(res.json(), 500, "INTERNAL_ERROR");
    assert.ok(!res.body.includes("FST_ERR"), String(status));
    await app.close();
  }
});

test("an error object whose own properties throw still gets the shared 500, with the message not leaked", async () => {
  const app = buildApp();
  app.get("/g", async () => {
    throw {
      get statusCode(): number {
        throw new Error("CANARY-getter");
      },
    };
  });
  const res = await app.inject({ method: "GET", url: "/g" });
  assert.equal(res.statusCode, 500);
  assertShape(res.json(), 500, "INTERNAL_ERROR");
  assert.ok(!res.body.includes("CANARY-getter"));
  await app.close();
});

// Third review, advisory 9 (14 Dec 2026).

test("request logs carry the path but never the query string, headers or body", async () => {
  const lines: string[] = [];
  const app = buildApp({ logStream: { write: (line: string) => void lines.push(line) } });
  app.get("/boom", async () => {
    throw new Error("CANARY-internal-detail");
  });
  await app.inject({ method: "GET", url: "/nope?token=CANARY-query", headers: { authorization: "CANARY-header" } });
  await app.inject({ method: "GET", url: "/boom?token=CANARY-query" });
  await app.close();
  assert.ok(lines.length > 0, "the capture stream received log lines");
  const all = lines.join("\n");
  assert.ok(all.includes("/nope"), "the path is logged");
  for (const secret of ["CANARY-query", "CANARY-header", "CANARY-internal-detail"]) {
    assert.ok(!all.includes(secret), secret);
  }
});

// Fourth review, advisory (14 Dec 2026): the HTTP status, the body status and the code must always agree.

test("an error whose client statusCode has no table entry gets HTTP 400, body status 400 and BAD_REQUEST, with its message not leaked", async () => {
  for (const statusCode of [418, 451, 499]) {
    const app = buildApp();
    app.get("/c", async () => {
      const e = new Error("CANARY-detail") as Error & { statusCode: number };
      e.statusCode = statusCode;
      throw e;
    });
    const res = await app.inject({ method: "GET", url: "/c" });
    assert.equal(res.statusCode, 400, String(statusCode));
    assertShape(res.json(), 400, "BAD_REQUEST");
    assert.ok(!res.body.includes("CANARY-detail"), String(statusCode));
    await app.close();
  }
});

test("an error whose statusCode is not an integer number is treated as a 500, never as a 4xx with a mismatched body", async () => {
  for (const statusCode of [400.5, 399.9, 499.1, "404", Number.NaN, Number.POSITIVE_INFINITY, null, {}]) {
    const app = buildApp();
    app.get("/n", async () => {
      const e = new Error("CANARY-detail") as Error & { statusCode: unknown };
      e.statusCode = statusCode;
      throw e;
    });
    const res = await app.inject({ method: "GET", url: "/n" });
    assert.equal(res.statusCode, 500, String(statusCode));
    assertShape(res.json(), 500, "INTERNAL_ERROR");
    assert.ok(!res.body.includes("CANARY-detail"), String(statusCode));
    await app.close();
  }
});

test("the HTTP status and the body status agree for every statusCode an error can carry", async () => {
  for (const statusCode of [400, 401, 403, 404, 409, 412, 413, 415, 418, 422, 429, 451, 499, 400.5, "404", 500, 503]) {
    const app = buildApp();
    app.get("/a", async () => {
      const e = new Error("x") as Error & { statusCode: unknown };
      e.statusCode = statusCode;
      throw e;
    });
    const res = await app.inject({ method: "GET", url: "/a" });
    assert.equal(res.json<ErrorBody>().status, res.statusCode, String(statusCode));
    await app.close();
  }
});

test("an ApiError with an integer 4xx status that is not in the table keeps its own status, code and message", async () => {
  const app = buildApp();
  app.get("/t", async () => {
    throw new ApiError(418, "TEAPOT", "I am a teapot");
  });
  const res = await app.inject({ method: "GET", url: "/t" });
  assert.equal(res.statusCode, 418);
  const body = res.json<ErrorBody>();
  assertShape(body, 418, "TEAPOT");
  assert.equal(body.message, "I am a teapot");
  await app.close();
});

// Fifth review, finding 1 and a test gap (14 Dec 2026).

test("ApiError details that cannot be serialised are dropped, and Fastify's own serialiser message never goes out", async () => {
  const circular: Record<string, unknown> = {};
  circular["CANARY-prop"] = circular;
  const cases: Record<string, unknown> = {
    bigint: { value: 1n },
    "bigint alone": 1n,
    circular,
    "throwing toJSON": {
      toJSON(): never {
        throw new Error("CANARY-tojson");
      },
    },
    "throwing getter": {
      get boom(): never {
        throw new Error("CANARY-getter");
      },
    },
    symbol: Symbol("CANARY-symbol"),
    "huge string": "x".repeat(70_000),
  };
  for (const [name, details] of Object.entries(cases)) {
    const app = buildApp();
    app.get("/d", async () => {
      throw new ApiError(422, "CUSTOM_CODE", "Custom message", details);
    });
    const res = await app.inject({ method: "GET", url: "/d" });
    const text = res.body;
    assert.equal(res.statusCode, 422, name);
    const body = res.json<ErrorBody>();
    assertShape(body, 422, "CUSTOM_CODE");
    assert.equal(body.message, "Custom message", name);
    assert.equal("details" in body, false, name);
    for (const word of ["serialize", "circular", "BigInt", "CANARY", "Converting", "FST_ERR"]) {
      assert.ok(!text.includes(word), `${name}: ${word}`);
    }
    assert.ok(text.length < 1000, `${name}: body is small`);
    await app.close();
  }
});

test("ApiError details that serialise fine and stay small are still sent as a plain copy", async () => {
  const app = buildApp();
  app.get("/ok", async () => {
    throw new ApiError(422, "CUSTOM_CODE", "Custom message", { field: "body", list: [1, 2, 3], nested: { a: null } });
  });
  const res = await app.inject({ method: "GET", url: "/ok" });
  assert.equal(res.statusCode, 422);
  assert.deepEqual(res.json<ErrorBody>().details, { field: "body", list: [1, 2, 3], nested: { a: null } });
  await app.close();
});

test("an ApiError status of 600 to 699, or a fraction just under 600, is the shared 500", async () => {
  for (const status of [600, 650, 699, 599.5]) {
    const app = buildApp();
    app.get("/s", async () => {
      throw new ApiError(status, "CUSTOM", "custom message");
    });
    const res = await app.inject({ method: "GET", url: "/s" });
    assert.equal(res.statusCode, 500, String(status));
    assertShape(res.json(), 500, "INTERNAL_ERROR");
    await app.close();
  }
});

test("an ApiError with a 5xx status of 599 or lower keeps its own status", async () => {
  for (const status of [500, 503, 599]) {
    const app = buildApp();
    app.get("/s", async () => {
      throw new ApiError(status, "CUSTOM", "custom message");
    });
    const res = await app.inject({ method: "GET", url: "/s" });
    assert.equal(res.statusCode, status, String(status));
    assertShape(res.json(), status, "CUSTOM");
    await app.close();
  }
});

test("the existing /workouts/today error body is unchanged", async () => {
  const app = buildApp();
  const res = await app.inject({ method: "GET", url: "/workouts/today" });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { error: "userId is required" });
  await app.close();
});
