import { createHash } from "node:crypto";
import type { ExtractedItem } from "./schema.js";

/**
 * Deterministic normalising (spec behaviour 16 and 23): unit conversion, de-duplication and printed-range comparison.
 * Plain application code, never the model. The original value, unit, date and printed range are always kept.
 */

export type RangeFlag = "below_printed_range" | "within_printed_range" | "above_printed_range";

export interface NormalisedRecord {
  key: string;
  original: { value: number | string; unit: string | null; dateText: string | null; referenceRange: string | null };
  /** The value in a standard unit, when the value is a number. A unit with no rule is kept as it is, never guessed. */
  canonical: { value: number; unit: string | null } | null;
  /** Hash of key, canonical value, canonical unit and date. The store adds the owner when it keys an upsert. */
  fingerprint: string;
  /** Comparison with the range printed in the source, in the original unit. A flag for attention only, never advice. */
  rangeFlag: RangeFlag | null;
  basis: ExtractedItem["basis"];
  planStatus: ExtractedItem["planStatus"];
  quote: string | null;
}

export interface Conflict {
  key: string;
  dateText: string | null;
  records: NormalisedRecord[];
}

/**
 * A reading that was merged into an earlier one because the two are equal after rounding to 2 decimals, although
 * they are not exactly equal (150 lb and 150.01 lb, or a pound and a kg reading of one weight). The merge is
 * deliberate, it is what lets a pound and a kg reading count as one record, but the dropped reading is listed here
 * so the second value is never lost silently.
 */
export interface NearDuplicate {
  key: string;
  dateText: string | null;
  /** Fingerprint of the record that was kept, found in `records`. The record itself is not repeated here. */
  keptFingerprint: string;
  dropped: { value: number | string; unit: string | null; quote: string | null };
}

/** Longest text kept in a near-duplicate entry, so up to 99 of them stay small (fifth review, advisory 9). */
export const MAX_NEAR_DUPLICATE_QUOTE = 120;
const clip = (s: string | null): string | null => (s === null ? null : s.slice(0, MAX_NEAR_DUPLICATE_QUOTE));

export interface NormaliseResult {
  records: NormalisedRecord[];
  conflicts: Conflict[];
  /** Every merged item, exact duplicates and near duplicates together. */
  duplicatesRemoved: number;
  nearDuplicates: NearDuplicate[];
}

interface UnitRule {
  to: string;
  factor: number;
}

// A Map, not an object: the unit comes from untrusted extractor output, and a name such as "constructor"
// or "__proto__" must never resolve to an Object.prototype member.
const UNIT_RULES: ReadonlyMap<string, UnitRule> = new Map<string, UnitRule>([
  ["lb", { to: "kg", factor: 0.45359237 }],
  ["lbs", { to: "kg", factor: 0.45359237 }],
  ["pound", { to: "kg", factor: 0.45359237 }],
  ["pounds", { to: "kg", factor: 0.45359237 }],
  ["in", { to: "cm", factor: 2.54 }],
  ["inch", { to: "cm", factor: 2.54 }],
  ["inches", { to: "cm", factor: 2.54 }],
  ["ft", { to: "cm", factor: 30.48 }],
  ["foot", { to: "cm", factor: 30.48 }],
  ["feet", { to: "cm", factor: 30.48 }],
]);

// NFKC makes the degree-celsius sign equal to "°C" and the micro sign equal to the Greek mu, so the same unit
// written two ways is one unit.
const unitName = (u: string | null): string | null => (u === null ? null : u.normalize("NFKC").trim().toLowerCase().replace(/\./g, ""));
const dateName = (d: string | null): string => (d === null ? "" : d.trim().toLowerCase().replace(/\s+/g, " "));
const round2 = (n: number): number => Math.round(n * 100) / 100;

const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/;

/** A number, or text that is only a plain number ("12.5"), as a number; anything else is text and gives null. */
function numericOf(value: number | string): number | null {
  if (typeof value === "number") return value;
  const t = value.trim();
  if (!PLAIN_NUMBER.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function ruleFor(unit: string | null): UnitRule | undefined {
  const name = unitName(unit);
  return name === null ? undefined : UNIT_RULES.get(name);
}

function canonicalOf(value: number | string, unit: string | null): NormalisedRecord["canonical"] {
  const n = numericOf(value);
  if (n === null) return null;
  const rule = ruleFor(unit);
  if (rule) return { value: round2(n * rule.factor), unit: rule.to };
  return { value: n, unit: unitName(unit) };
}

/** The value in the standard unit before rounding, used only to tell an exact duplicate from a near one. */
function exactCanonicalValue(value: number | string, unit: string | null): number | null {
  const n = numericOf(value);
  if (n === null) return null;
  const rule = ruleFor(unit);
  return rule ? n * rule.factor : n;
}

const sameExactly = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

const RANGE = /^\s*(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)/i;

function rangeFlagOf(rawValue: number | string, printed: string | null): RangeFlag | null {
  const value = numericOf(rawValue);
  if (value === null || printed === null) return null;
  const m = RANGE.exec(printed);
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = Number(m[2]);
  if (!(lo <= hi)) return null;
  if (value < lo) return "below_printed_range";
  if (value > hi) return "above_printed_range";
  return "within_printed_range";
}

function valueUnitRepr(value: number | string, canonical: NormalisedRecord["canonical"], unit: string | null): [number | string, string | null] {
  return [canonical ? canonical.value : String(value).trim().toLowerCase(), canonical ? canonical.unit : unitName(unit)];
}

// Basis and plan status are part of the identity: a planned and a completed item, or a measured and a
// self-reported one, are different facts and must both survive (spec behaviour 24).
function fingerprintOf(it: ExtractedItem, value: number | string, canonical: NormalisedRecord["canonical"]): string {
  const [valueRepr, unitRepr] = valueUnitRepr(value, canonical, it.unit);
  return createHash("sha256")
    .update(JSON.stringify([it.key, valueRepr, unitRepr, dateName(it.dateText), it.basis, it.planStatus]))
    .digest("hex");
}

export function normaliseItems(items: readonly ExtractedItem[]): NormaliseResult {
  const byFingerprint = new Map<string, NormalisedRecord>();
  const exactOfKept = new Map<string, number | null>();
  const nearDuplicates: NearDuplicate[] = [];
  let duplicatesRemoved = 0;

  for (const it of items) {
    if (it.value === null) continue;
    const canonical = canonicalOf(it.value, it.unit);
    const fingerprint = fingerprintOf(it, it.value, canonical);
    const kept = byFingerprint.get(fingerprint);
    if (kept) {
      duplicatesRemoved += 1;
      // Equal after rounding but not exactly equal: the merge stands, the dropped reading is listed.
      const a = exactOfKept.get(fingerprint) ?? null;
      const b = exactCanonicalValue(it.value, it.unit);
      if (a !== null && b !== null && !sameExactly(a, b)) {
        nearDuplicates.push({
          key: it.key,
          dateText: clip(it.dateText),
          keptFingerprint: kept.fingerprint,
          dropped: { value: typeof it.value === "string" ? it.value.slice(0, MAX_NEAR_DUPLICATE_QUOTE) : it.value, unit: clip(it.unit), quote: clip(it.quote) },
        });
      }
      continue;
    }
    exactOfKept.set(fingerprint, exactCanonicalValue(it.value, it.unit));
    byFingerprint.set(fingerprint, {
      key: it.key,
      original: { value: it.value, unit: it.unit, dateText: it.dateText, referenceRange: it.referenceRange },
      canonical,
      fingerprint,
      rangeFlag: rangeFlagOf(it.value, it.referenceRange),
      basis: it.basis,
      planStatus: it.planStatus,
      quote: it.quote,
    });
  }

  const records = [...byFingerprint.values()];

  // Same item, date and plan status but different values: show them together and let the customer choose.
  // Never merge. The same value with a different basis is two records, not a conflict.
  const groups = new Map<string, NormalisedRecord[]>();
  for (const r of records) {
    const g = JSON.stringify([r.key, dateName(r.original.dateText), r.planStatus]);
    const list = groups.get(g);
    if (list) list.push(r);
    else groups.set(g, [r]);
  }
  const conflicts: Conflict[] = [];
  for (const list of groups.values()) {
    const distinct = new Set(list.map((r) => JSON.stringify(valueUnitRepr(r.original.value, r.canonical, r.original.unit))));
    if (distinct.size > 1) conflicts.push({ key: list[0].key, dateText: list[0].original.dateText, records: list });
  }

  return { records, conflicts, duplicatesRemoved, nearDuplicates };
}
