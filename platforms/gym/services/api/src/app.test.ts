import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "./app.js";

test("GET /health returns ok", async () => {
  const app = buildApp();
  const res = await app.inject({ method: "GET", url: "/health" });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { status: "ok" });
  await app.close();
});

test("GET /workouts/today requires userId", async () => {
  const app = buildApp();
  const res = await app.inject({ method: "GET", url: "/workouts/today" });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("GET /workouts/today returns a WorkoutSummary", async () => {
  const app = buildApp();
  const res = await app.inject({ method: "GET", url: "/workouts/today?userId=u1" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.userId, "u1");
  assert.equal(typeof body.minutes, "number");
  assert.equal(typeof body.caloriesBurned, "number");
  await app.close();
});
