import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Consent, CreateResult, ImportPatch, ImportStore, NewImport } from "./ports.js";
import { IllegalTransitionError } from "./state.js";

// The store contract: any ImportStore implementation must pass this (spec task 6; task 15 reuses it for MongoDB).
// Synthetic ids and keys only.

type StoreUnderTest = ImportStore & { grantConsent?(ownerId: string, consent?: Consent): void };

const NOW = "2026-12-14T10:00:00.000Z";
const LATER = "2026-12-14T10:05:00.000Z";

let counter = 0;
function newImport(overrides: Partial<NewImport> = {}): NewImport {
  counter += 1;
  return {
    id: `imp-c${counter}`,
    ownerId: "owner-a",
    idempotencyKey: `key-c${counter}`,
    requestHash: `hash-c${counter}`,
    now: NOW,
    ...overrides,
  };
}

function created(result: CreateResult) {
  assert.equal(result.kind, "created");
  if (result.kind !== "created") throw new Error("unreachable");
  return result.record;
}

export function runStoreContract(name: string, makeStore: () => StoreUnderTest): void {
  describe(`store contract: ${name}`, () => {
    it("create returns a new import at CREATED, version 1, with empty counts and no preview", async () => {
      const store = makeStore();
      const input = newImport();
      const record = created(await store.create(input));
      assert.equal(record.id, input.id);
      assert.equal(record.ownerId, input.ownerId);
      assert.equal(record.status, "CREATED");
      assert.equal(record.version, 1);
      assert.equal(record.idempotencyKey, input.idempotencyKey);
      assert.equal(record.requestHash, input.requestHash);
      assert.equal(record.createdAt, NOW);
      assert.equal(record.updatedAt, NOW);
      assert.equal(record.errorCategory, null);
      assert.equal(record.preview, null);
      assert.deepEqual(record.counts, { items: 0, readable: 0, unreadable: 0, conflicts: 0, nearDuplicates: 0 });
    });

    it("the same owner, key and body give the original import back (replay)", async () => {
      const store = makeStore();
      const first = created(await store.create(newImport({ idempotencyKey: "k1", requestHash: "h1" })));
      const again = await store.create(newImport({ idempotencyKey: "k1", requestHash: "h1" }));
      assert.equal(again.kind, "replay");
      if (again.kind === "replay") assert.equal(again.record.id, first.id);
    });

    it("the same owner and key with a different body is key_reused", async () => {
      const store = makeStore();
      created(await store.create(newImport({ idempotencyKey: "k1", requestHash: "h1" })));
      const again = await store.create(newImport({ idempotencyKey: "k1", requestHash: "h2" }));
      assert.equal(again.kind, "key_reused");
    });

    it("a second import by the same owner with a new key is active_exists while the first is active", async () => {
      const store = makeStore();
      created(await store.create(newImport({ idempotencyKey: "k1", requestHash: "h1" })));
      const second = await store.create(newImport({ idempotencyKey: "k2", requestHash: "h2" }));
      assert.equal(second.kind, "active_exists");
    });

    it("another owner may use the same key and is not blocked by the first owner's active import", async () => {
      const store = makeStore();
      created(await store.create(newImport({ ownerId: "owner-a", idempotencyKey: "k1", requestHash: "h1" })));
      const other = await store.create(newImport({ ownerId: "owner-b", idempotencyKey: "k1", requestHash: "h1" }));
      assert.equal(other.kind, "created");
    });

    it("after the first import reaches a terminal state the same owner may create again", async () => {
      const store = makeStore();
      const first = created(await store.create(newImport({ idempotencyKey: "k1", requestHash: "h1" })));
      const failed = await store.update(first.ownerId, first.id, { status: "CREATED", version: first.version }, { status: "FAILED" }, LATER);
      assert.ok(failed);
      const second = await store.create(newImport({ idempotencyKey: "k2", requestHash: "h2" }));
      assert.equal(second.kind, "created");
    });

    it("get returns the owner's import, and null for another owner's id exactly as for a missing id", async () => {
      const store = makeStore();
      const record = created(await store.create(newImport({ ownerId: "owner-a" })));
      const own = await store.get("owner-a", record.id);
      assert.equal(own?.id, record.id);
      const other = await store.get("owner-b", record.id);
      const missing = await store.get("owner-a", "imp-does-not-exist");
      assert.equal(other, null);
      assert.equal(missing, null);
    });

    it("update applies the patch, returns version + 1 and the new time when status and version match", async () => {
      const store = makeStore();
      const record = created(await store.create(newImport()));
      const patch: ImportPatch = {
        status: "PROCESSING",
        errorCategory: null,
        counts: { items: 3, readable: 2, unreadable: 1, conflicts: 0, nearDuplicates: 0 },
        preview: [],
      };
      const updated = await store.update(record.ownerId, record.id, { status: "CREATED", version: 1 }, patch, LATER);
      assert.ok(updated);
      assert.equal(updated.status, "PROCESSING");
      assert.equal(updated.version, 2);
      assert.equal(updated.updatedAt, LATER);
      assert.equal(updated.createdAt, NOW);
      assert.deepEqual(updated.counts, patch.counts);
      assert.deepEqual(updated.preview, []);
      const read = await store.get(record.ownerId, record.id);
      assert.equal(read?.version, 2);
      assert.equal(read?.status, "PROCESSING");
    });

    it("update returns null on a stale version and changes nothing", async () => {
      const store = makeStore();
      const record = created(await store.create(newImport()));
      const first = await store.update(record.ownerId, record.id, { status: "CREATED", version: 1 }, { status: "PROCESSING" }, LATER);
      assert.ok(first);
      const stale = await store.update(record.ownerId, record.id, { status: "PROCESSING", version: 1 }, { status: "FAILED" }, LATER);
      assert.equal(stale, null);
      assert.equal((await store.get(record.ownerId, record.id))?.status, "PROCESSING");
    });

    it("update returns null on a wrong expected status", async () => {
      const store = makeStore();
      const record = created(await store.create(newImport()));
      const wrong = await store.update(record.ownerId, record.id, { status: "PROCESSING", version: 1 }, { status: "FAILED" }, LATER);
      assert.equal(wrong, null);
      assert.equal((await store.get(record.ownerId, record.id))?.status, "CREATED");
    });

    it("update returns null for a missing id and for another owner's id, and changes nothing", async () => {
      const store = makeStore();
      const record = created(await store.create(newImport({ ownerId: "owner-a" })));
      const missing = await store.update("owner-a", "imp-does-not-exist", { status: "CREATED", version: 1 }, { status: "PROCESSING" }, LATER);
      const foreign = await store.update("owner-b", record.id, { status: "CREATED", version: 1 }, { status: "PROCESSING" }, LATER);
      assert.equal(missing, null);
      assert.equal(foreign, null);
      const read = await store.get("owner-a", record.id);
      assert.equal(read?.status, "CREATED");
      assert.equal(read?.version, 1);
    });

    it("update cannot change id, ownerId, idempotencyKey or requestHash, even if a caller passes them", async () => {
      const store = makeStore();
      const record = created(await store.create(newImport({ ownerId: "owner-a", idempotencyKey: "k1", requestHash: "h1" })));
      const sneaky = {
        status: "PROCESSING",
        id: "imp-other",
        ownerId: "owner-b",
        idempotencyKey: "k-other",
        requestHash: "h-other",
      } as unknown as ImportPatch;
      const updated = await store.update("owner-a", record.id, { status: "CREATED", version: 1 }, sneaky, LATER);
      assert.ok(updated);
      assert.equal(updated.id, record.id);
      assert.equal(updated.ownerId, "owner-a");
      assert.equal(updated.idempotencyKey, "k1");
      assert.equal(updated.requestHash, "h1");
      assert.equal(await store.get("owner-b", record.id), null);
      assert.equal((await store.get("owner-a", "imp-other")), null);
    });

    it("update to a status that is not a legal transition throws IllegalTransitionError and changes nothing", async () => {
      const store = makeStore();
      const record = created(await store.create(newImport()));
      await assert.rejects(
        store.update(record.ownerId, record.id, { status: "CREATED", version: 1 }, { status: "CONFIRMED" }, LATER),
        (error: unknown) => error instanceof IllegalTransitionError,
      );
      const read = await store.get(record.ownerId, record.id);
      assert.equal(read?.status, "CREATED");
      assert.equal(read?.version, 1);
    });

    it("20 simultaneous creates with the same owner, key and body give one created and 19 replays", async () => {
      const store = makeStore();
      const results = await Promise.all(
        Array.from({ length: 20 }, () => store.create(newImport({ ownerId: "owner-a", idempotencyKey: "same", requestHash: "same-hash" }))),
      );
      assert.equal(results.filter((r) => r.kind === "created").length, 1);
      assert.equal(results.filter((r) => r.kind === "replay").length, 19);
      const ids = new Set(results.map((r) => (r.kind === "created" || r.kind === "replay" ? r.record.id : "none")));
      assert.equal(ids.size, 1);
    });

    it("20 simultaneous creates with different keys for one owner give one created and 19 active_exists", async () => {
      const store = makeStore();
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) => store.create(newImport({ ownerId: "owner-a", idempotencyKey: `key-${i}`, requestHash: `hash-${i}` }))),
      );
      assert.equal(results.filter((r) => r.kind === "created").length, 1);
      assert.equal(results.filter((r) => r.kind === "active_exists").length, 19);
    });

    it("getConsent is null until consent is granted, and one owner's consent is not another's", async () => {
      const store = makeStore();
      assert.equal(await store.getConsent("owner-a"), null);
      if (typeof store.grantConsent !== "function") return;
      const consent: Consent = { purpose: "external AI extraction", version: "v1", grantedAt: NOW };
      store.grantConsent("owner-a", consent);
      assert.deepEqual(await store.getConsent("owner-a"), consent);
      assert.equal(await store.getConsent("owner-b"), null);
    });
  });
}
