import {
  ACTIVE_STATES,
  type Consent,
  type CreateResult,
  type ImportPatch,
  type ImportRecord,
  type ImportStore,
  type NewImport,
} from "./ports.js";
import { IllegalTransitionError, type ImportState, canTransition } from "./state.js";

// In-memory ImportStore for Phase 1 and for tests (spec task 6). Each method decides and changes state in one
// synchronous step, so it is atomic even when many calls are started at once. Records are copied on the way in
// and out, so a caller can never change what the store holds.

export class MemoryImportStore implements ImportStore {
  private readonly records = new Map<string, ImportRecord>();
  private readonly consents = new Map<string, Consent>();

  create(input: NewImport): Promise<CreateResult> {
    const sameKey = this.findByKey(input.ownerId, input.idempotencyKey);
    if (sameKey !== undefined) {
      return Promise.resolve(
        sameKey.requestHash === input.requestHash
          ? { kind: "replay", record: structuredClone(sameKey) }
          : { kind: "key_reused" },
      );
    }
    for (const record of this.records.values()) {
      if (record.ownerId === input.ownerId && ACTIVE_STATES.includes(record.status)) {
        return Promise.resolve({ kind: "active_exists" });
      }
    }
    const record: ImportRecord = {
      id: input.id,
      ownerId: input.ownerId,
      status: "CREATED",
      version: 1,
      idempotencyKey: input.idempotencyKey,
      requestHash: input.requestHash,
      createdAt: input.now,
      updatedAt: input.now,
      errorCategory: null,
      counts: { items: 0, readable: 0, unreadable: 0, conflicts: 0, nearDuplicates: 0 },
      preview: null,
    };
    this.records.set(this.keyFor(record.ownerId, record.id), record);
    return Promise.resolve({ kind: "created", record: structuredClone(record) });
  }

  get(ownerId: string, id: string): Promise<ImportRecord | null> {
    const record = this.records.get(this.keyFor(ownerId, id));
    return Promise.resolve(record === undefined ? null : structuredClone(record));
  }

  update(
    ownerId: string,
    id: string,
    expected: { status: ImportState; version: number },
    patch: ImportPatch,
    now: string,
  ): Promise<ImportRecord | null> {
    const record = this.records.get(this.keyFor(ownerId, id));
    if (record === undefined || record.status !== expected.status || record.version !== expected.version) {
      return Promise.resolve(null);
    }
    if (patch.status !== undefined && patch.status !== record.status && !canTransition(record.status, patch.status)) {
      return Promise.reject(new IllegalTransitionError(record.status, patch.status));
    }
    // Only these four fields can change. id, ownerId, idempotencyKey and requestHash never do, whatever the caller passes.
    const copy = structuredClone({
      status: patch.status,
      errorCategory: patch.errorCategory,
      counts: patch.counts,
      preview: patch.preview,
    });
    if (copy.status !== undefined) record.status = copy.status;
    if (copy.errorCategory !== undefined) record.errorCategory = copy.errorCategory;
    if (copy.counts !== undefined) record.counts = copy.counts;
    if (copy.preview !== undefined) record.preview = copy.preview;
    record.version += 1;
    record.updatedAt = now;
    return Promise.resolve(structuredClone(record));
  }

  getConsent(ownerId: string): Promise<Consent | null> {
    const consent = this.consents.get(ownerId);
    return Promise.resolve(consent === undefined ? null : structuredClone(consent));
  }

  /** Test helper: records consent for an owner. The real consent flow is a later task. */
  grantConsent(
    ownerId: string,
    consent: Consent = { purpose: "external AI extraction", version: "test-v1", grantedAt: "2026-12-14T10:00:00.000Z" },
  ): void {
    this.consents.set(ownerId, structuredClone(consent));
  }

  private keyFor(ownerId: string, id: string): string {
    return JSON.stringify([ownerId, id]);
  }

  private findByKey(ownerId: string, idempotencyKey: string): ImportRecord | undefined {
    for (const record of this.records.values()) {
      if (record.ownerId === ownerId && record.idempotencyKey === idempotencyKey) return record;
    }
    return undefined;
  }
}

export function createMemoryStore(): MemoryImportStore {
  return new MemoryImportStore();
}
