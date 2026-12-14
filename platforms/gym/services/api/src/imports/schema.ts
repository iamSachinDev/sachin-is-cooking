/**
 * Strict schema for what the extractor returns (spec behaviour 22 and 24).
 * The extractor output is untrusted data: anything unknown, mistyped or oversized is rejected, never repaired.
 * Hand-written so no validator dependency is chosen yet.
 */

// Limits are [TBC] (spec open question on limits). Named here so they change in one place.
export const MAX_ITEMS = 100;
export const MAX_STRING = 200;
export const MAX_QUOTE = 500;
export const MAX_ABS_VALUE = 1e9;
/** A quote shorter than this proves nothing about a value. [TBC] */
export const MIN_QUOTE = 3;
/** The longest source text parsed. A longer one is refused before any scan. [TBC] */
export const MAX_SOURCE_CHARS = 100_000;

export type ExtractionStatus = "stated" | "not_stated" | "unclear";
export type Basis = "measured" | "self_reported" | "estimated";
export type PlanStatus = "planned" | "completed";
/** Set by the server only. The extractor cannot set it: an output that includes the field is rejected. */
export type Verification = "extracted" | "user_edited" | "user_confirmed" | "rejected";

export interface ExtractedItem {
  key: string;
  value: number | string | null;
  unit: string | null;
  dateText: string | null;
  status: ExtractionStatus;
  basis: Basis | null;
  planStatus: PlanStatus | null;
  quote: string | null;
  /** The range printed in the source, kept as written (spec behaviour 23 and 27). Never computed. */
  referenceRange: string | null;
  verification: "extracted";
}

export type ExtractionErrorCategory = "bad_type" | "unknown_field" | "too_long" | "out_of_range" | "too_many_items" | "source_too_large";

export type ParseResult =
  | { ok: true; items: ExtractedItem[]; downgraded: number }
  | { ok: false; category: ExtractionErrorCategory; itemIndex?: number };

const STATUSES: readonly string[] = ["stated", "not_stated", "unclear"];
const BASES: readonly string[] = ["measured", "self_reported", "estimated"];
const PLAN_STATUSES: readonly string[] = ["planned", "completed"];
const ITEM_FIELDS: ReadonlySet<string> = new Set([
  "key",
  "value",
  "unit",
  "dateText",
  "status",
  "basis",
  "planStatus",
  "quote",
  "referenceRange",
]);
const KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

type Fail = { ok: false; category: ExtractionErrorCategory; itemIndex?: number };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function optionalString(v: unknown, max: number): { ok: true; value: string | null } | { ok: false; category: "bad_type" | "too_long" } {
  if (v === undefined || v === null) return { ok: true, value: null };
  if (typeof v !== "string") return { ok: false, category: "bad_type" };
  if (v.length > max) return { ok: false, category: "too_long" };
  return { ok: true, value: v };
}

function optionalEnum<T extends string>(v: unknown, allowed: readonly string[]): { ok: true; value: T | null } | { ok: false } {
  if (v === undefined || v === null) return { ok: true, value: null };
  if (typeof v === "string" && allowed.includes(v)) return { ok: true, value: v as T };
  return { ok: false };
}

function parseItem(raw: unknown, index: number, source: string, normSource: string): { ok: true; item: ExtractedItem; downgraded: boolean } | Fail {
  const fail = (category: ExtractionErrorCategory): Fail => ({ ok: false, category, itemIndex: index });
  if (!isRecord(raw)) return fail("bad_type");
  for (const k of Object.keys(raw)) if (!ITEM_FIELDS.has(k)) return fail("unknown_field");

  if (typeof raw.key !== "string" || !KEY_PATTERN.test(raw.key)) return fail("bad_type");

  let value: number | string | null;
  if (raw.value === null) value = null;
  else if (typeof raw.value === "number") {
    if (!Number.isFinite(raw.value) || Math.abs(raw.value) > MAX_ABS_VALUE) return fail("out_of_range");
    value = raw.value;
  } else if (typeof raw.value === "string") {
    if (raw.value.length > MAX_STRING) return fail("too_long");
    value = raw.value;
  } else return fail("bad_type");

  if (typeof raw.status !== "string" || !STATUSES.includes(raw.status)) return fail("bad_type");
  const status = raw.status as ExtractionStatus;

  const unit = optionalString(raw.unit, MAX_STRING);
  if (!unit.ok) return fail(unit.category);
  const dateText = optionalString(raw.dateText, MAX_STRING);
  if (!dateText.ok) return fail(dateText.category);
  const quote = optionalString(raw.quote, MAX_QUOTE);
  if (!quote.ok) return fail(quote.category);
  const referenceRange = optionalString(raw.referenceRange, MAX_STRING);
  if (!referenceRange.ok) return fail(referenceRange.category);
  const basis = optionalEnum<Basis>(raw.basis, BASES);
  if (!basis.ok) return fail("bad_type");
  const planStatus = optionalEnum<PlanStatus>(raw.planStatus, PLAN_STATUSES);
  if (!planStatus.ok) return fail("bad_type");

  const quoteText = quote.value;
  const quoteInSource = quoteText !== null && quoteText.length >= MIN_QUOTE && source.includes(quoteText);

  // Nothing is invented. A claim needs a quote that is in the source, and the quote must show the value, for
  // 'stated' and for 'unclear' alike: an unquoted number never survives, whatever status the extractor gave it.
  const supported = quoteInSource && value !== null && quoteContainsValue(quoteText, value);
  const claimsSomething = status === "stated" || (status === "unclear" && value !== null);
  const downgraded = claimsSomething && !supported;

  if (downgraded || status === "not_stated") {
    // Every claim field is cleared, not only the value: a unit, date or range beside a 'not_stated' item
    // would be an unquoted claim stored as data.
    return {
      ok: true,
      downgraded,
      item: {
        key: raw.key,
        value: null,
        unit: null,
        dateText: null,
        status: "not_stated",
        basis: null,
        planStatus: null,
        quote: null,
        referenceRange: null,
        verification: "extracted",
      },
    };
  }

  // A unit, date or printed range is a claim about the source too. Keep it only when its text is in the source
  // (case and spacing ignored); otherwise drop it and count the item as downgraded. The range flag is computed
  // from this field, so an invented range would otherwise produce an invented flag.
  // A printed range describes this item's own value, so it must be in this item's own quote as a whole token.
  // A unit is stricter: it must sit right after the value in the quote ("80 kg"), so the front of a compound unit
  // ("kg" in "kg/m2", "mg" in "mg/dL") or a later word ("ft" in "70 kg ft") is never taken as the unit, and a unit
  // on another line is not this item's unit. A date may come from anywhere in the source, because one heading
  // date often covers a whole page.
  let fieldDropped = false;
  const keep = (text: string | null, accepts: (folded: string) => boolean): string | null => {
    if (text === null) return null;
    const f = fold(text);
    if (f !== "" && accepts(f)) return text;
    fieldDropped = true;
    return null;
  };
  const foldedQuote = quoteInSource && quoteText !== null ? fold(quoteText) : "";
  const lowerQuote = quoteInSource && quoteText !== null ? quoteText.toLowerCase() : "";
  const keptUnit = keep(unit.value, (f) => unitFollowsValue(lowerQuote, value, f));
  const keptDate = keep(dateText.value, (f) => containsToken(normSource, f));
  const keptRange = keep(referenceRange.value, (f) => containsToken(foldedQuote, f));

  return {
    ok: true,
    downgraded: fieldDropped,
    item: {
      key: raw.key,
      value,
      unit: keptUnit,
      dateText: keptDate,
      status,
      basis: basis.value,
      planStatus: planStatus.value,
      quote: quoteInSource ? quoteText : null,
      referenceRange: keptRange,
      verification: "extracted",
    },
  };
}

const fold = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** True when `needle` is in `hay` and is not the middle of a longer word or number ("g" is not in "kg"). */
function containsToken(hay: string, needle: string): boolean {
  const startsWord = WORD_CHAR.test(needle[0]);
  const endsWord = WORD_CHAR.test(needle[needle.length - 1]);
  let from = 0;
  for (;;) {
    const at = hay.indexOf(needle, from);
    if (at === -1) return false;
    const before = at === 0 ? "" : hay[at - 1];
    const after = hay[at + needle.length] ?? "";
    if (!(startsWord && WORD_CHAR.test(before)) && !(endsWord && WORD_CHAR.test(after))) return true;
    from = at + 1;
    if (startsWord) {
      // A needle that starts with a word character can only start a word, so no later start inside this word run
      // can match. Skipping the whole run keeps the scan linear (fifth review, finding 2).
      let p = at;
      while (p < hay.length && WORD_CHAR.test(hay[p])) p += 1;
      if (p > from) from = p;
    }
  }
}

// A number in a quote. A comma counts only inside a real thousands grouping (1,000 or 1,00,000), so "10,5" is
// two numbers and "8,10,12" is three. A minus counts only when no letter, digit or dot comes before it, so the
// dash in "10-12 reps" is not a sign. The second alternative picks up numbers the first one refuses.
const NUMBER_IN_TEXT = /(?<![\w.])-?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3}|\d+)(?:\.\d+)?|\d+(?:\.\d+)?/g;

// A unit that would be extended by the next character is not complete: "kg" before "/m2", "mg" before "/dL",
// "x10" before "^9", or a unit followed by a letter or digit ("ft" in "fte").
const UNIT_EXTENDER = /[\p{L}\p{N}/^]/u;
const HORIZONTAL_GAP = /^[ \t ]+/;
const LETTER = /\p{L}/u;
const IN_AS_A_WORD = /^[ \t ]+[\p{L}\p{N}]/u;

/**
 * True when the number at [start, end) of `quote` is part of scientific notation or a power: the mantissa or the
 * exponent of "1.5e3", or the 10 and the 9 of "x10^9" or "x10⁹". Such a digit is not a value of its own.
 */
function isExponentPart(quote: string, start: number, end: number): boolean {
  const before = quote.slice(Math.max(0, start - 3), start);
  const after = quote.slice(end, end + 3);
  return /\^$/.test(before) || /\d[eE][+-]?$/.test(before) || /^\^/.test(after) || /^[eE][+-]?\d/.test(after) || /^[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]/.test(after);
}

/** The numbers of a quote that can stand as a value, each with its end position and numeric value. */
function* valueTokens(quote: string): Generator<{ end: number; value: number }> {
  for (const m of quote.matchAll(NUMBER_IN_TEXT)) {
    const end = m.index + m[0].length;
    if (isExponentPart(quote, m.index, end)) continue;
    yield { end, value: Number(m[0].replace(/,/g, "")) };
  }
}

/**
 * True when `unit` (already folded) stands right after a number in `quote` that equals `value`, with only spaces,
 * tabs or no-break spaces between (never a line break), and is not the front of a longer unit. `quote` is lower
 * case but keeps its line breaks. A text value has no number to stand after, so for text the unit only has to be
 * a whole token of the quote.
 */
function unitFollowsValue(quote: string, value: number | string | null, unit: string): boolean {
  if (value === null) return false;
  if (typeof value === "string") return containsToken(fold(quote), unit);
  for (const t of valueTokens(quote)) {
    if (t.value !== value) continue;
    const rest = quote.slice(t.end).replace(HORIZONTAL_GAP, "");
    if (!rest.startsWith(unit)) continue;
    const next = rest[unit.length] ?? "";
    // "ft" before "-lb" is the front of a compound unit; a hyphen before a digit is a range ("80kg-90kg").
    if (next === "-" && LETTER.test(rest[unit.length + 1] ?? "")) continue;
    if (next !== "" && UNIT_EXTENDER.test(next)) continue;
    // "in" followed by a word or number is the word "in" ("Run 5 in 30 min"), not inches.
    if (unit === "in" && IN_AS_A_WORD.test(rest.slice(unit.length))) continue;
    return true;
  }
  return false;
}

/** True when the quoted text contains the claimed value: a number by numeric equality, a string by text. */
function quoteContainsValue(quote: string, value: number | string): boolean {
  // A text value shorter than MIN_QUOTE ("a") would be "shown" by almost any quote, so it proves nothing.
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    return v.length >= MIN_QUOTE && quote.toLowerCase().includes(v);
  }
  for (const t of valueTokens(quote)) if (t.value === value) return true;
  return false;
}

/** Validates untrusted extractor output against the strict schema and the source text. Errors never echo the input. */
export function parseExtraction(raw: unknown, source: string): ParseResult {
  if (!isRecord(raw)) return { ok: false, category: "bad_type" };
  for (const k of Object.keys(raw)) if (k !== "items") return { ok: false, category: "unknown_field" };
  if (!Array.isArray(raw.items)) return { ok: false, category: "bad_type" };
  if (raw.items.length > MAX_ITEMS) return { ok: false, category: "too_many_items" };
  if (source.length > MAX_SOURCE_CHARS) return { ok: false, category: "source_too_large" };

  const items: ExtractedItem[] = [];
  let downgraded = 0;
  const normSource = fold(source);
  for (let i = 0; i < raw.items.length; i += 1) {
    const r = parseItem(raw.items[i], i, source, normSource);
    if (!r.ok) return r;
    items.push(r.item);
    if (r.downgraded) downgraded += 1;
  }
  return { ok: true, items, downgraded };
}
