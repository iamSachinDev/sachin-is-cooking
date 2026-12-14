import type { ExtractedItem } from "./schema.js";
import type { NormalisedRecord } from "./normalise.js";
import type { ImportState } from "./state.js";

// Ports for the import routes (spec task 6). The store, the extractor, the clock and the id generator are
// interfaces so Phase 1 runs on in-memory fakes with synthetic data; a real MongoDB store and a real provider are
// separate gated tasks. Nothing here holds raw submitted text: the routes keep only what the preview needs.

export interface Consent {
  purpose: string;
  version: string;
  /** ISO timestamp. */
  grantedAt: string;
}

/** One row of the preview, in a stable order. */
export interface PreviewItem {
  /** Position in the preview, from 0. This is the stable order. */
  index: number;
  /** False when the extractor could not state the value (status not_stated or unclear): shown, not usable. */
  readable: boolean;
  /** The item as it passed the strict schema. */
  item: ExtractedItem;
  /** Deterministic normalisation of a readable item; null for an unreadable one. */
  record: NormalisedRecord | null;
}

export interface ImportCounts {
  items: number;
  readable: number;
  unreadable: number;
  conflicts: number;
  nearDuplicates: number;
}

export interface ImportRecord {
  id: string;
  /** From the verified session only (spec behaviour 1). */
  ownerId: string;
  status: ImportState;
  /** Starts at 1; every successful update adds 1. */
  version: number;
  idempotencyKey: string;
  /** Hash of the request body, so the same key with a different body can be told apart. */
  requestHash: string;
  createdAt: string;
  updatedAt: string;
  /** A sanitised category only, never a message. */
  errorCategory: string | null;
  counts: ImportCounts;
  preview: readonly PreviewItem[] | null;
}

export type NewImport = Pick<ImportRecord, "id" | "ownerId" | "idempotencyKey" | "requestHash"> & { now: string };

export type CreateResult =
  | { kind: "created"; record: ImportRecord }
  /** Same owner, same key, same body: the original import. */
  | { kind: "replay"; record: ImportRecord }
  /** Same owner and key but a different body (spec behaviour 5: 422). */
  | { kind: "key_reused" }
  /** Another import by this owner is still active (spec behaviour 15: 409). */
  | { kind: "active_exists" };

export type ImportPatch = Partial<Pick<ImportRecord, "status" | "errorCategory" | "counts" | "preview">>;

/** States in which an import blocks a new one for the same owner. */
export const ACTIVE_STATES: readonly ImportState[] = ["CREATED", "PROCESSING", "NEEDS_REVIEW", "CONFIRMED"];

export interface ImportStore {
  /** Atomic: the unique key (ownerId, idempotencyKey) and the one-active-import rule are decided in one step. */
  create(input: NewImport): Promise<CreateResult>;
  /** Every read is filtered by owner. Another owner's id gives null, the same as a missing id. */
  get(ownerId: string, id: string): Promise<ImportRecord | null>;
  /** Conditional update on status and version. Returns the new record, or null if the id is not this owner's or
   * the expected status or version no longer holds. Adds 1 to the version. */
  update(
    ownerId: string,
    id: string,
    expected: { status: ImportState; version: number },
    patch: ImportPatch,
    now: string,
  ): Promise<ImportRecord | null>;
  /** The recorded consent for external AI processing, or null (spec behaviour 19). */
  getConsent(ownerId: string): Promise<Consent | null>;
}

/** The AI provider. Returns the provider's raw JSON, which is untrusted: the route validates it. It is never
 * given a customer id or a database handle (spec behaviour 21). */
export interface Extractor {
  extract(input: { text: string }): Promise<unknown>;
}

export interface Clock {
  now(): Date;
}

export interface Ids {
  next(): string;
}

/** Resolves the verified customer id from a request, or null when there is no valid session. Real sessions come
 * with Part 0; Phase 1 tests use a fake and say so in their names. */
export type SessionResolver = (request: { headers: Record<string, string | string[] | undefined> }) => string | null;

export interface ImportsDeps {
  store: ImportStore;
  extractor: Extractor;
  clock: Clock;
  ids: Ids;
  session: SessionResolver;
  /** Overrides EXTRACT_TIMEOUT_MS (tests use a small value). */
  extractTimeoutMs?: number;
}
