import assert from "node:assert/strict";
import { test } from "node:test";
import { IMPORT_STATES, IllegalTransitionError, canTransition, isTerminal, transition } from "./state.js";

const LEGAL: Record<string, string[]> = {
  CREATED: ["PROCESSING", "FAILED", "CANCELLED"],
  PROCESSING: ["NEEDS_REVIEW", "FAILED", "CANCELLED"],
  NEEDS_REVIEW: ["CONFIRMED", "FAILED", "CANCELLED"],
  CONFIRMED: ["COMPLETED", "FAILED"],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};

test("the seven states from the spec exist, with no VALIDATING state", () => {
  assert.deepEqual(
    [...IMPORT_STATES].sort(),
    ["CANCELLED", "COMPLETED", "CONFIRMED", "CREATED", "FAILED", "NEEDS_REVIEW", "PROCESSING"],
  );
});

test("every pair of states: only the legal transitions are allowed", () => {
  for (const from of IMPORT_STATES) {
    for (const to of IMPORT_STATES) {
      const expected = LEGAL[from].includes(to);
      assert.equal(canTransition(from, to), expected, `${from} -> ${to}`);
    }
  }
});

test("COMPLETED, FAILED and CANCELLED are terminal and accept nothing", () => {
  for (const s of ["COMPLETED", "FAILED", "CANCELLED"] as const) {
    assert.equal(isTerminal(s), true, s);
    for (const to of IMPORT_STATES) assert.equal(canTransition(s, to), false, `${s} -> ${to}`);
  }
  assert.equal(isTerminal("NEEDS_REVIEW"), false);
});

test("a legal transition returns the new state", () => {
  assert.equal(transition("CREATED", "PROCESSING"), "PROCESSING");
});

test("an illegal transition throws a typed error that names both states", () => {
  assert.throws(
    () => transition("NEEDS_REVIEW", "COMPLETED"),
    (e: unknown) => e instanceof IllegalTransitionError && e.from === "NEEDS_REVIEW" && e.to === "COMPLETED",
  );
});

test("NEEDS_REVIEW cannot skip confirm: a record is never saved before the customer confirms", () => {
  assert.equal(canTransition("NEEDS_REVIEW", "COMPLETED"), false);
  assert.equal(canTransition("PROCESSING", "CONFIRMED"), false);
});

// Edge cases (14 Dec 2026).

test("a state that is not one of the seven never transitions, and never throws a TypeError", () => {
  for (const bad of ["constructor", "__proto__", "toString", "hasOwnProperty", "created", "", "VALIDATING"]) {
    const s = bad as never;
    assert.equal(canTransition(s, "FAILED"), false, bad);
    assert.equal(canTransition("CREATED", s), false, bad);
    assert.equal(isTerminal(s), false, bad);
    assert.throws(() => transition(s, "FAILED"), IllegalTransitionError, bad);
  }
});

test("a state can not move to itself", () => {
  for (const s of IMPORT_STATES) assert.equal(canTransition(s, s), false, s);
});

test("every state can reach FAILED or is already finished, so an import can never be stuck with no exit", () => {
  for (const s of IMPORT_STATES) assert.ok(isTerminal(s) || canTransition(s, "FAILED"), s);
});

test("CONFIRMED can not be cancelled: once the customer confirmed, saving either completes or fails", () => {
  assert.equal(canTransition("CONFIRMED", "CANCELLED"), false);
});

test("an illegal transition message names both states and carries no other text", () => {
  assert.throws(() => transition("FAILED", "PROCESSING"), { message: "Illegal import transition FAILED -> PROCESSING" });
});
