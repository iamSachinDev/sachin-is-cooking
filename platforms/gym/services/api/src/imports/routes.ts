import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { ApiError } from "../errors.js";
import {
  DEFAULT_PAGE_SIZE,
  EXTRACT_TIMEOUT_MS,
  MAX_IDEMPOTENCY_KEY_CHARS,
  MAX_IMPORT_TEXT_CHARS,
  MAX_PAGE_SIZE,
} from "./limits.js";
import { normaliseItems } from "./normalise.js";
import type { ImportCounts, ImportRecord, ImportsDeps, PreviewItem } from "./ports.js";
import { InputTooLargeError, redactForProvider } from "./redact.js";
import { parseExtraction } from "./schema.js";
import { canTransition, transition } from "./state.js";

// Import routes for Phase 1 (spec tasks 7 and 8): create, status and a paged preview.
//
// Registered only when `buildApp` is given the deps, so production exposes nothing until Part 0 provides a real
// session and store. Rules that hold on every route (spec behaviours 1, 2, 34):
// - the customer id comes only from `deps.session`; a body or query customer id is never read;
// - another customer's id, a missing id and a malformed id are the same 404;
// - an ApiError carries a fixed message and never text, quotes, values or provider output.

const ZERO_COUNTS: ImportCounts = { items: 0, readable: 0, unreadable: 0, conflicts: 0, nearDuplicates: 0 };
// What `Ids` produces is a short token. Anything else cannot be an id, so it is a 404 and never reaches the store.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const DIGITS = /^\d{1,9}$/;

const notFound = () => new ApiError(404, "NOT_FOUND", "Not found");

function ownerOf(deps: ImportsDeps, request: FastifyRequest): string {
  const owner = deps.session(request);
  if (owner === null || owner === "") throw new ApiError(401, "UNAUTHENTICATED", "Authentication is required");
  return owner;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function idempotencyKeyOf(request: FastifyRequest): string {
  const key = request.headers["idempotency-key"];
  if (typeof key !== "string" || key.length === 0 || key.length > MAX_IDEMPOTENCY_KEY_CHARS) {
    throw new ApiError(400, "IDEMPOTENCY_KEY_REQUIRED", "A valid Idempotency-Key header is required");
  }
  return key;
}

/** Only `{ text: string }` is accepted. Any other field, including a customer id, is a 400 and is never read. */
function textOf(body: unknown): string {
  if (!isPlainObject(body)) throw new ApiError(400, "INVALID_BODY", "The request body is not valid");
  for (const k of Object.keys(body)) {
    if (k !== "text") throw new ApiError(400, "INVALID_BODY", "The request body is not valid");
  }
  if (typeof body.text !== "string" || body.text.trim() === "") {
    throw new ApiError(400, "INVALID_BODY", "The request body is not valid");
  }
  return body.text;
}

class ExtractionTimeout extends Error {}

/** Rejects with ExtractionTimeout after `ms`. The timer is always cleared, so it never keeps the process alive. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ExtractionTimeout()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

type Outcome =
  | { ok: true; preview: PreviewItem[]; counts: ImportCounts }
  | { ok: false; category: string; counts: ImportCounts };

/**
 * Runs redaction, the extractor, the strict schema and normalising on the text. Every failure becomes a sanitised
 * category: no message, text or provider output leaves this function.
 */
async function runExtraction(deps: ImportsDeps, text: string): Promise<Outcome> {
  try {
    // The exact text sent to the extractor is the source the schema checks quotes against (task 5, open for Part B).
    const sent = redactForProvider(text).text;
    const raw = await withTimeout(deps.extractor.extract({ text: sent }), deps.extractTimeoutMs ?? EXTRACT_TIMEOUT_MS);
    const parsed = parseExtraction(raw, sent);
    if (!parsed.ok) return { ok: false, category: parsed.category, counts: ZERO_COUNTS };

    const readable = parsed.items.filter((i) => i.status === "stated");
    const set = normaliseItems(readable);
    const counts: ImportCounts = {
      items: parsed.items.length,
      readable: readable.length,
      unreadable: parsed.items.length - readable.length,
      conflicts: set.conflicts.length,
      nearDuplicates: set.nearDuplicates.length,
    };
    if (readable.length === 0) return { ok: false, category: "no_usable_items", counts };

    // Each row carries its own record. Normalising an item alone is deterministic and gives the same fingerprint it
    // has in the whole set, so the preview keeps one row per extracted item, in the extractor's order.
    const preview: PreviewItem[] = parsed.items.map((item, index) => {
      const isReadable = item.status === "stated";
      return { index, readable: isReadable, item, record: isReadable ? (normaliseItems([item]).records[0] ?? null) : null };
    });
    return { ok: true, preview, counts };
  } catch (error) {
    const category =
      error instanceof InputTooLargeError ? "input_too_large" : error instanceof ExtractionTimeout ? "extraction_timeout" : "extraction_failed";
    return { ok: false, category, counts: ZERO_COUNTS };
  }
}

/**
 * Phase 1 processes the import inline, before the 202 is sent, so tests are deterministic. The real worker, with a
 * lease and a retry cap (spec behaviour 13), is a later task. Raw text is used here and never stored.
 */
async function process(deps: ImportsDeps, ownerId: string, created: ImportRecord, text: string): Promise<ImportRecord> {
  const now = () => deps.clock.now().toISOString();
  try {
    const processing = await deps.store.update(
      ownerId,
      created.id,
      { status: created.status, version: created.version },
      { status: transition(created.status, "PROCESSING") },
      now(),
    );
    if (processing === null) throw new ApiError(409, "IMPORT_CHANGED", "The import changed while it was being processed");

    const outcome = await runExtraction(deps, text);
    const done = await deps.store.update(
      ownerId,
      created.id,
      { status: processing.status, version: processing.version },
      outcome.ok
        ? { status: transition(processing.status, "NEEDS_REVIEW"), preview: outcome.preview, counts: outcome.counts, errorCategory: null }
        : { status: transition(processing.status, "FAILED"), preview: null, counts: outcome.counts, errorCategory: outcome.category },
      now(),
    );
    if (done === null) throw new ApiError(409, "IMPORT_CHANGED", "The import changed while it was being processed");
    return done;
  } catch (error) {
    // Nothing in Phase 1 can finish a stuck import (no worker, lease or cancel), and an active import blocks the
    // customer with a 409. So any failure after the import exists ends it as FAILED, best effort, then the original
    // error goes on to the shared handler (seventh review, item 1).
    await markFailed(deps, ownerId, created.id, now());
    throw error;
  }
}

/** Best effort and never throws. It re-reads the import first, because a failed update may or may not have been
 * applied: it fails the import from whatever state it is really in, unless that state is already final. */
async function markFailed(deps: ImportsDeps, ownerId: string, id: string, now: string): Promise<void> {
  try {
    const current = await deps.store.get(ownerId, id);
    if (current === null || !canTransition(current.status, "FAILED")) return;
    await deps.store.update(
      ownerId,
      id,
      { status: current.status, version: current.version },
      { status: "FAILED", preview: null, errorCategory: "processing_error" },
      now,
    );
  } catch {
    // The store is down. The import stays as it is; the client still gets the shared 500.
  }
}

async function load(deps: ImportsDeps, request: FastifyRequest, importId: string): Promise<ImportRecord> {
  const ownerId = ownerOf(deps, request);
  if (!ID_PATTERN.test(importId)) throw notFound();
  const record = await deps.store.get(ownerId, importId);
  if (record === null) throw notFound();
  return record;
}

function pageParam(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !DIGITS.test(value)) throw new ApiError(400, "INVALID_PAGE", "Invalid page parameters");
  const n = Number(value);
  if (n < min || n > max) throw new ApiError(400, "INVALID_PAGE", "Invalid page parameters");
  return n;
}

function previewRow(p: PreviewItem) {
  const r = p.record;
  return {
    index: p.index,
    readable: p.readable,
    key: p.item.key,
    value: p.item.value,
    unit: p.item.unit,
    dateText: p.item.dateText,
    referenceRange: p.item.referenceRange,
    status: p.item.status,
    basis: p.item.basis,
    planStatus: p.item.planStatus,
    quote: p.item.quote,
    normalised: r === null ? null : { canonical: r.canonical, rangeFlag: r.rangeFlag, fingerprint: r.fingerprint },
  };
}

export function registerImportRoutes(app: FastifyInstance, deps: ImportsDeps): void {
  app.post("/api/v1/profile-imports", async (request, reply) => {
    const ownerId = ownerOf(deps, request);
    const key = idempotencyKeyOf(request);
    const text = textOf(request.body);
    // Rejected, never truncated, and before redaction or the extractor run (spec behaviour 11).
    if (text.length > MAX_IMPORT_TEXT_CHARS) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "The request body is too large");
    // No consent, no external call (spec behaviour 19).
    if ((await deps.store.getConsent(ownerId)) === null) {
      throw new ApiError(400, "CONSENT_REQUIRED", "Consent for external processing is required");
    }

    const result = await deps.store.create({
      id: deps.ids.next(),
      ownerId,
      idempotencyKey: key,
      requestHash: createHash("sha256").update(text).digest("hex"),
      now: deps.clock.now().toISOString(),
    });
    if (result.kind === "key_reused") throw new ApiError(422, "IDEMPOTENCY_KEY_REUSED", "The Idempotency-Key was used with a different request");
    if (result.kind === "active_exists") throw new ApiError(409, "ACTIVE_IMPORT_EXISTS", "Another import is still in progress");

    // A replay returns the original import as it is now (202, same shape) and does not run the extractor again.
    const record = result.kind === "replay" ? result.record : await process(deps, ownerId, result.record, text);
    return reply.code(202).send({ id: record.id, status: record.status, version: record.version });
  });

  app.get<{ Params: { importId: string } }>("/api/v1/profile-imports/:importId", async (request) => {
    const r = await load(deps, request, request.params.importId);
    return { id: r.id, status: r.status, version: r.version, counts: r.counts, errorCategory: r.errorCategory };
  });

  app.get<{ Params: { importId: string } }>("/api/v1/profile-imports/:importId/preview", async (request) => {
    const r = await load(deps, request, request.params.importId);
    const query = request.query as Record<string, unknown>;
    const limit = pageParam(query.limit, DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
    const offset = pageParam(query.offset, 0, 0, Number.MAX_SAFE_INTEGER);
    // A failed, cancelled or still-running import has no preview: 409, not an empty list.
    if (r.preview === null) throw new ApiError(409, "PREVIEW_NOT_READY", "The preview is not available");
    const items = r.preview.slice(offset, offset + limit).map(previewRow);
    return { items, page: { limit, offset, total: r.preview.length } };
  });
}
