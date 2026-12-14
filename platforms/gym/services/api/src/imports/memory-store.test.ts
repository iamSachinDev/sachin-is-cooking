import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryStore } from "./memory-store.js";
import type { PreviewItem } from "./ports.js";
import type { ExtractedItem } from "./schema.js";
import { runStoreContract } from "./store-contract.js";

runStoreContract("memory store", () => createMemoryStore());

describe("memory store: records are copies", () => {
  const item: ExtractedItem = {
    key: "weight",
    value: 80,
    unit: "kg",
    dateText: null,
    status: "stated",
    basis: "measured",
    planStatus: null,
    quote: "Weight 80 kg",
    referenceRange: null,
    verification: "extracted",
  };
  const previewItem: PreviewItem = { index: 0, readable: true, item: { ...item }, record: null };

  it("mutating a record returned by create, get or update does not change what the store holds", async () => {
    const store = createMemoryStore();
    const result = await store.create({ id: "imp-1", ownerId: "owner-a", idempotencyKey: "k1", requestHash: "h1", now: "2026-12-14T10:00:00.000Z" });
    assert.equal(result.kind, "created");
    if (result.kind !== "created") return;
    result.record.status = "COMPLETED";
    result.record.counts.items = 999;
    const read = await store.get("owner-a", "imp-1");
    assert.equal(read?.status, "CREATED");
    assert.equal(read?.counts.items, 0);

    const updated = await store.update(
      "owner-a",
      "imp-1",
      { status: "CREATED", version: 1 },
      { status: "PROCESSING", preview: [previewItem] },
      "2026-12-14T10:05:00.000Z",
    );
    assert.ok(updated?.preview);
    updated.preview[0]!.item.value = 1;
    (updated.preview as PreviewItem[]).push({ ...previewItem, index: 1 });
    const again = await store.get("owner-a", "imp-1");
    assert.equal(again?.preview?.length, 1);
    assert.equal(again?.preview?.[0]?.item.value, 80);
    again!.preview![0]!.item.key = "changed";
    assert.equal((await store.get("owner-a", "imp-1"))?.preview?.[0]?.item.key, "weight");
  });

  it("the patch a caller passes in is copied: changing it afterwards does not change the stored record", async () => {
    const store = createMemoryStore();
    await store.create({ id: "imp-1", ownerId: "owner-a", idempotencyKey: "k1", requestHash: "h1", now: "2026-12-14T10:00:00.000Z" });
    const preview = [{ ...previewItem, item: { ...item } }];
    await store.update("owner-a", "imp-1", { status: "CREATED", version: 1 }, { preview }, "2026-12-14T10:05:00.000Z");
    preview[0]!.item.value = 1;
    preview.push({ ...previewItem, index: 1 });
    const read = await store.get("owner-a", "imp-1");
    assert.equal(read?.preview?.length, 1);
    assert.equal(read?.preview?.[0]?.item.value, 80);
  });

  it("the consent a caller passes in and the one read back are copies", async () => {
    const store = createMemoryStore();
    const consent = { purpose: "external AI extraction", version: "v1", grantedAt: "2026-12-14T10:00:00.000Z" };
    store.grantConsent("owner-a", consent);
    consent.version = "changed";
    const read = await store.getConsent("owner-a");
    assert.equal(read?.version, "v1");
    read!.version = "changed-again";
    assert.equal((await store.getConsent("owner-a"))?.version, "v1");
  });
});
