import { MAX_REDACT_CHARS } from "./redact.js";

// Limits for the import routes, in one file (spec behaviour 11). Every number here is [TBC, owner]: they are
// placeholders so the limits are enforced and tested, not decided values.

/** Longest submitted text, in characters. Over this is rejected, never truncated. [TBC] */
export const MAX_IMPORT_TEXT_CHARS = MAX_REDACT_CHARS;

/** Longest Idempotency-Key header. [TBC] */
export const MAX_IDEMPOTENCY_KEY_CHARS = 128;

/** How long the extractor may take before the import is marked FAILED (category extraction_timeout), in
 * milliseconds. [TBC] */
export const EXTRACT_TIMEOUT_MS = 30_000;

/** Preview page size when the caller gives none, and the most a caller may ask for. [TBC] */
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;
