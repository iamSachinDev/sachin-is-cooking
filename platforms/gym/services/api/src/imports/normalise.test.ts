import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_NEAR_DUPLICATE_QUOTE, normaliseItems } from "./normalise.js";
import type { ExtractedItem } from "./schema.js";

// Synthetic items only.
function item(over: Partial<ExtractedItem>): ExtractedItem {
  return {
    key: "weight",
    value: 71.8,
    unit: "kg",
    dateText: "14 Dec 2026",
    status: "stated",
    basis: "measured",
    planStatus: null,
    quote: "Weight: 71.8 kg",
    referenceRange: null,
    verification: "extracted",
    ...over,
  };
}

test("pounds convert to kg and the original value, unit and date stay beside the result", () => {
  const { records } = normaliseItems([item({ value: 154, unit: "lb" })]);
  assert.equal(records.length, 1);
  assert.deepEqual(records[0].canonical, { value: 69.85, unit: "kg" });
  assert.deepEqual(records[0].original, { value: 154, unit: "lb", dateText: "14 Dec 2026", referenceRange: null });
});

test("inches and feet convert to cm", () => {
  const r = normaliseItems([item({ key: "waist", value: 32, unit: "in" }), item({ key: "height", value: 5.5, unit: "ft" })]);
  assert.deepEqual(r.records[0].canonical, { value: 81.28, unit: "cm" });
  assert.deepEqual(r.records[1].canonical, { value: 167.64, unit: "cm" });
});

test("unit spellings are matched without case or full stops", () => {
  const r = normaliseItems([item({ value: 154, unit: "LBS." })]);
  assert.deepEqual(r.records[0].canonical, { value: 69.85, unit: "kg" });
});

test("a unit with no rule is kept as it is, never guessed", () => {
  const r = normaliseItems([
    item({ key: "resting_heart_rate", value: 62, unit: "bpm" }),
    item({ key: "weight", value: 11.3, unit: "stone" }),
    item({ key: "mood", value: 7, unit: null }),
  ]);
  assert.deepEqual(r.records[0].canonical, { value: 62, unit: "bpm" });
  assert.deepEqual(r.records[1].canonical, { value: 11.3, unit: "stone" });
  assert.deepEqual(r.records[2].canonical, { value: 7, unit: null });
});

test("a text value is kept and has no canonical form", () => {
  const r = normaliseItems([item({ key: "diet_type", value: "vegetarian", unit: null })]);
  assert.equal(r.records[0].canonical, null);
  assert.equal(r.records[0].original.value, "vegetarian");
});

test("items with no value are not turned into records", () => {
  const r = normaliseItems([item({ value: null, status: "unclear", quote: null })]);
  assert.equal(r.records.length, 0);
});

test("the same record twice gives one record with one fingerprint", () => {
  const r = normaliseItems([item({}), item({})]);
  assert.equal(r.records.length, 1);
  assert.equal(r.duplicatesRemoved, 1);
  assert.match(r.records[0].fingerprint, /^[0-9a-f]{64}$/);
});

test("the same reading in pounds and in kg is one record", () => {
  const r = normaliseItems([item({ value: 154, unit: "lb" }), item({ value: 69.85, unit: "kg" })]);
  assert.equal(r.records.length, 1);
  assert.equal(r.duplicatesRemoved, 1);
});

test("a different key, value or date gives a different fingerprint, and the same input always gives the same one", () => {
  const base = normaliseItems([item({})]).records[0].fingerprint;
  assert.equal(normaliseItems([item({})]).records[0].fingerprint, base);
  for (const over of [{ key: "waist" }, { value: 72.0 }, { dateText: "15 Dec 2026" }]) {
    assert.notEqual(normaliseItems([item(over)]).records[0].fingerprint, base, JSON.stringify(over));
  }
});

test("a date written with different spacing or case is the same date", () => {
  const r = normaliseItems([item({ dateText: "14 Dec 2026" }), item({ dateText: "  14  dec 2026 " })]);
  assert.equal(r.records.length, 1);
});

test("conflicting values for the same item and date are shown side by side, never merged", () => {
  const r = normaliseItems([item({ value: 71.8 }), item({ value: 72.4, quote: "Weight: 72.4 kg" })]);
  assert.equal(r.records.length, 2);
  assert.equal(r.conflicts.length, 1);
  assert.equal(r.conflicts[0].key, "weight");
  assert.deepEqual(
    r.conflicts[0].records.map((x) => x.original.value),
    [71.8, 72.4],
  );
});

test("different dates for the same item are not a conflict", () => {
  const r = normaliseItems([item({ dateText: "13 Dec 2026" }), item({ dateText: "14 Dec 2026", value: 72.4 })]);
  assert.equal(r.records.length, 2);
  assert.equal(r.conflicts.length, 0);
});

test("a value is compared with the printed range in the original unit, and flagged only", () => {
  const f = (value: number, referenceRange: string | null) =>
    normaliseItems([item({ key: "resting_heart_rate", unit: "bpm", value, referenceRange })]).records[0].rangeFlag;
  assert.equal(f(120, "60-100"), "above_printed_range");
  assert.equal(f(50, "60 - 100"), "below_printed_range");
  assert.equal(f(80, "60 to 100"), "within_printed_range");
  assert.equal(f(80, "60 – 100"), "within_printed_range");
  assert.equal(f(80, "normal"), null);
  assert.equal(f(80, null), null);
});

test("the printed reference range is preserved as written", () => {
  const r = normaliseItems([item({ value: 120, unit: "bpm", referenceRange: "60-100" })]);
  assert.equal(r.records[0].original.referenceRange, "60-100");
});

test("no advice, diagnosis or recommendation text is produced for an out-of-range value", () => {
  const r = normaliseItems([item({ key: "resting_heart_rate", unit: "bpm", value: 140, referenceRange: "60-100" })]);
  assert.ok(!/should|recommend|consult|doctor|diagnos|risk|healthy/i.test(JSON.stringify(r)));
});

// Review findings 1 and 7 (14 Dec 2026).

test("a unit named like an Object.prototype member is just a unit: nothing is merged or given a null value", () => {
  const r = normaliseItems([
    item({ unit: "constructor", value: 70 }),
    item({ unit: "constructor", value: 99 }),
    item({ unit: "__proto__", value: 5 }),
  ]);
  assert.equal(r.records.length, 3);
  assert.equal(r.duplicatesRemoved, 0);
  assert.deepEqual(
    r.records.map((x) => x.canonical?.value),
    [70, 99, 5],
  );
});

test("a planned and a completed item with the same key, value and date are both kept, and are not a conflict", () => {
  const r = normaliseItems([
    item({ key: "workout_minutes", value: 45, unit: "min", planStatus: "planned" }),
    item({ key: "workout_minutes", value: 45, unit: "min", planStatus: "completed" }),
  ]);
  assert.equal(r.records.length, 2);
  assert.equal(r.conflicts.length, 0);
});

test("the same value with a different basis is two records but not a conflict", () => {
  const r = normaliseItems([item({ basis: "measured" }), item({ basis: "self_reported" })]);
  assert.equal(r.records.length, 2);
  assert.equal(r.conflicts.length, 0);
});

// Edge cases (14 Dec 2026).

test("no items gives an empty result", () => {
  assert.deepEqual(normaliseItems([]), { records: [], conflicts: [], duplicatesRemoved: 0, nearDuplicates: [] });
});

// Fourth review advisories (14 Dec 2026).

test("the same temperature written with the degree-celsius sign or the degree sign and C is one record", () => {
  const r = normaliseItems([item({ key: "temp", value: 37, unit: "℃" }), item({ key: "temp", value: 37, unit: "°C" })]);
  assert.equal(r.records.length, 1);
  assert.equal(r.duplicatesRemoved, 1);
  assert.equal(r.conflicts.length, 0);
});

test("the micro sign and the Greek mu in a unit are the same unit", () => {
  const r = normaliseItems([item({ key: "dose", value: 22, unit: "µg/L" }), item({ key: "dose", value: 22, unit: "μg/L" })]);
  assert.equal(r.records.length, 1);
  assert.equal(r.conflicts.length, 0);
});

test("a number and the same number written as text are one record, and the original text is kept", () => {
  const r = normaliseItems([item({ value: 12.5 }), item({ value: "12.5" })]);
  assert.equal(r.records.length, 1);
  assert.equal(r.duplicatesRemoved, 1);
  const alone = normaliseItems([item({ value: "12.5" })]);
  assert.deepEqual(alone.records[0].canonical, { value: 12.5, unit: "kg" });
  assert.equal(alone.records[0].original.value, "12.5");
});

test("text that is not a plain number stays text with no canonical value", () => {
  for (const v of ["Phase 2", "12.5.1", "1e3", "", " "]) {
    const r = normaliseItems([item({ value: v })]);
    assert.equal(r.records.length, 1, JSON.stringify(v));
    assert.equal(r.records[0].canonical, null, JSON.stringify(v));
  }
});

test("two readings that differ only by rounding are merged but the dropped one is listed, never lost silently", () => {
  const r = normaliseItems([item({ value: 150, unit: "lb" }), item({ value: 150.01, unit: "lb", quote: "Weight: 150.01 lb" })]);
  assert.equal(r.records.length, 1);
  assert.equal(r.duplicatesRemoved, 1);
  assert.equal(r.nearDuplicates.length, 1);
  const n = r.nearDuplicates[0];
  assert.equal(n.key, "weight");
  assert.equal(n.keptFingerprint, r.records[0].fingerprint, "the kept record is named by its fingerprint");
  assert.ok(!("kept" in n), "the whole kept record is not repeated in the entry");
  assert.deepEqual(n.dropped, { value: 150.01, unit: "lb", quote: "Weight: 150.01 lb" });
});

// Fifth review, advisory 9 (14 Dec 2026).

test("99 near duplicates with 500-character quotes stay under 40 KB, and a dropped quote is cut to the stated limit", () => {
  const quote = "Weight: 150 lb " + "x".repeat(485);
  assert.equal(quote.length, 500);
  const items = [item({ value: 150, unit: "lb", quote })];
  for (let i = 1; i <= 99; i += 1) items.push(item({ value: 150 + i * 0.0001, unit: "lb", quote }));
  const r = normaliseItems(items);
  assert.equal(r.records.length, 1);
  assert.equal(r.nearDuplicates.length, 99);
  const size = JSON.stringify(r.nearDuplicates).length;
  assert.ok(size < 40_000, `${size} bytes`);
  for (const n of r.nearDuplicates) assert.ok((n.dropped.quote ?? "").length <= MAX_NEAR_DUPLICATE_QUOTE);
});

test("a very small value that rounds to zero is still listed as a near duplicate of another small value", () => {
  const r = normaliseItems([item({ value: 0.01, unit: "lb" }), item({ value: 0.005, unit: "lb" })]);
  assert.equal(r.records.length, 1);
  assert.equal(r.nearDuplicates.length, 1);
  assert.equal(r.nearDuplicates[0].dropped.value, 0.005);
});

test("an exact duplicate is not a near duplicate, and a pound and a kg reading of one weight is listed so both stay visible", () => {
  const exact = normaliseItems([item({ value: 150, unit: "lb" }), item({ value: 150, unit: "lb" })]);
  assert.equal(exact.duplicatesRemoved, 1);
  assert.equal(exact.nearDuplicates.length, 0);
  const mixed = normaliseItems([item({ value: 154, unit: "lb" }), item({ value: 69.85, unit: "kg", quote: "Weight: 69.85 kg" })]);
  assert.equal(mixed.records.length, 1);
  assert.equal(mixed.nearDuplicates.length, 1);
  assert.equal(mixed.nearDuplicates[0].dropped.unit, "kg");
});

test("an item with no date is the same record twice, and differs from the same item with a date", () => {
  const r = normaliseItems([item({ dateText: null }), item({ dateText: null }), item({ dateText: "14 Dec 2026" })]);
  assert.equal(r.records.length, 2);
  assert.equal(r.duplicatesRemoved, 1);
});

test("text values are the same record when they differ only by case and spacing", () => {
  const r = normaliseItems([
    item({ key: "diet_type", value: "Vegetarian", unit: null }),
    item({ key: "diet_type", value: "  vegetarian ", unit: null }),
  ]);
  assert.equal(r.records.length, 1);
});

// Changed 14 Dec 2026 (fourth review): this used to expect two records. A reading and the same reading written as
// text are one fact, so they are one record; the first one's original value is kept.
test("a number and the same digits as text are one record, with the first original value kept", () => {
  const r = normaliseItems([item({ key: "mood", value: 7, unit: null }), item({ key: "mood", value: "7", unit: null })]);
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].original.value, 7);
  assert.equal(r.duplicatesRemoved, 1);
});

test("two different values on one date with one plan status are a conflict, and a planned and a completed value are not", () => {
  const plan = (value: number, planStatus: "planned" | "completed") => item({ key: "workout_minutes", unit: "min", value, planStatus });
  assert.equal(normaliseItems([plan(45, "planned"), plan(60, "planned")]).conflicts.length, 1);
  assert.equal(normaliseItems([plan(45, "planned"), plan(60, "completed")]).conflicts.length, 0);
});

test("three conflicting values give one conflict holding all three, in the order given", () => {
  const r = normaliseItems([item({ value: 70 }), item({ value: 71 }), item({ value: 72 })]);
  assert.equal(r.conflicts.length, 1);
  assert.deepEqual(
    r.conflicts[0].records.map((x) => x.original.value),
    [70, 71, 72],
  );
});

test("the first of two duplicates is the one kept", () => {
  const r = normaliseItems([item({ quote: "first quote" }), item({ quote: "second quote" })]);
  assert.equal(r.records[0].quote, "first quote");
});

test("a value on the edge of the printed range is within it, and a reversed or unreadable range gives no flag", () => {
  const f = (value: number, referenceRange: string) => normaliseItems([item({ unit: "bpm", value, referenceRange })]).records[0].rangeFlag;
  assert.equal(f(60, "60-100"), "within_printed_range");
  assert.equal(f(100, "60-100"), "within_printed_range");
  assert.equal(f(80, "100-60"), null);
  assert.equal(f(80, "less than 100"), null);
  assert.equal(f(80, ""), null);
});

test("a text value has no range flag even when a range is printed", () => {
  assert.equal(normaliseItems([item({ key: "diet_type", value: "vegetarian", unit: null, referenceRange: "1-2" })]).records[0].rangeFlag, null);
});

test("conversion rounds to two decimals and does not change the original", () => {
  const r = normaliseItems([item({ value: 1, unit: "lb" }), item({ key: "height", value: 70, unit: "in" })]);
  assert.deepEqual(r.records[0].canonical, { value: 0.45, unit: "kg" });
  assert.deepEqual(r.records[1].canonical, { value: 177.8, unit: "cm" });
  assert.equal(r.records[0].original.value, 1);
});

test("normalising never changes its input", () => {
  const items = [item({ value: 154, unit: "lb" }), item({ value: 154, unit: "lb" })];
  const before = JSON.stringify(items);
  items.forEach(Object.freeze);
  normaliseItems(items);
  assert.equal(JSON.stringify(items), before);
});

test("the fingerprint is the same whatever order the items arrive in", () => {
  const a = item({ key: "weight" });
  const b = item({ key: "waist", value: 82, unit: "cm" });
  const fp = (items: ExtractedItem[]) => normaliseItems(items).records.map((r) => r.fingerprint).sort();
  assert.deepEqual(fp([a, b]), fp([b, a]));
});
