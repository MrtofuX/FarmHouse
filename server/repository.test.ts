import test from "node:test";
import assert from "node:assert/strict";
import { totalVarianceValue } from "../src/lib/calc";
import { SEED_SKUS } from "../src/lib/data/seed";
import { DomainNotFoundError, DomainValidationError } from "./middleware";
import { InMemorySeedRepository } from "./repository";

test("InMemorySeedRepository hydrates from seed.ts and returns deep-cloned snapshots", async () => {
  const repo = new InMemorySeedRepository();
  const snap1 = await repo.getSnapshot();

  assert.equal(snap1.version, 1);
  assert.equal(snap1.skus.length, SEED_SKUS.length);
  assert.ok(snap1.suppliers.length > 0);

  // Mutating returned snapshot must not corrupt repository state
  snap1.skus[0].theoreticalQty = 9999;
  const snap2 = await repo.getSnapshot();
  assert.equal(snap2.skus[0].theoreticalQty, SEED_SKUS[0].theoreticalQty);
});

test("createSku adds a new item, aligns counts[0] baseline, and rejects duplicates", async () => {
  const repo = new InMemorySeedRepository();
  const { sku, version } = await repo.createSku({
    name: "日本吉品鮑 25頭",
    category: "鮑魚",
    unit: "斤",
    minQty: 4,
    yieldStd: 2.3,
    unitPrice: 9200,
    initialQty: 2.5,
  });

  assert.equal(version, 2);
  assert.equal(sku.name, "日本吉品鮑 25頭");
  assert.equal(sku.theoreticalQty, 2.5);

  const snap = await repo.getSnapshot();
  assert.equal(snap.skus.length, SEED_SKUS.length + 1);
  const countItem = snap.counts[0].items.find((i) => i.skuId === sku.id);
  assert.ok(countItem);
  assert.equal(countItem.actualQty, 2.5);

  await assert.rejects(
    () =>
      repo.createSku({
        name: "日本吉品鮑 25頭",
        category: "鮑魚",
        unit: "斤",
        minQty: 3,
        yieldStd: 2.2,
        unitPrice: 9000,
        initialQty: 0,
      }),
    DomainValidationError
  );
});

test("addIntake atomically updates stock, price, and physical count baseline without false variance", async () => {
  const repo = new InMemorySeedRepository();
  const before = await repo.getSnapshot();
  const varianceBefore = totalVarianceValue(before.skus, before.counts[0]);
  const saBefore = before.skus.find((s) => s.id === "abalone-sa-20")!;

  const { intake, state } = await repo.addIntake({
    supplier: "永利海味批發（示範）",
    invoiceNo: "INV-TEST-01",
    date: "2026-11-24",
    source: "manual",
    lines: [
      {
        skuId: "abalone-sa-20",
        rawName: "南非乾鮑 20頭",
        qty: 3.0,
        unit: "斤",
        unitPrice: saBefore.unitPrice, // unchanged unit price -> variance must remain identical
        confidence: 1,
      },
    ],
  });

  assert.equal(intake.total, 3.0 * saBefore.unitPrice);
  assert.equal(state.version, 2);

  const saAfter = state.skus.find((s) => s.id === "abalone-sa-20")!;
  assert.equal(saAfter.theoreticalQty, saBefore.theoreticalQty + 3.0);

  // Key invariant: incoming delivery must NOT create artificial stock-count loss
  const varianceAfter = totalVarianceValue(state.skus, state.counts[0]);
  assert.equal(varianceAfter, varianceBefore);

  // Unknown SKU rejects atomically without mutating valid lines in the same request
  const qtyBeforeFail = saAfter.theoreticalQty;
  await assert.rejects(
    () =>
      repo.addIntake({
        supplier: "測試",
        source: "manual",
        lines: [
          {
            skuId: "abalone-sa-20",
            rawName: "南非乾鮑 20頭",
            qty: 5,
            unit: "斤",
            unitPrice: 6800,
            confidence: 1,
          },
          {
            skuId: "non-existent-sku",
            rawName: "不存在",
            qty: 1,
            unit: "斤",
            unitPrice: 100,
            confidence: 1,
          },
        ],
      }),
    DomainNotFoundError
  );

  const afterFail = await repo.getSnapshot();
  assert.equal(
    afterFail.skus.find((s) => s.id === "abalone-sa-20")!.theoreticalQty,
    qtyBeforeFail
  );
});

test("addIntake recovers newly created SKU via skuSnapshot after serverless cold start", async () => {
  const coldRepo = new InMemorySeedRepository();
  const { intake, state } = await coldRepo.addIntake({
    supplier: "永利海味批發（示範）",
    date: "2026-11-24",
    source: "manual",
    lines: [
      {
        skuId: "sku-cold-start-001",
        rawName: "日本網鮑 15頭",
        qty: 2.5,
        unit: "斤",
        unitPrice: 12000,
        confidence: 1,
        skuSnapshot: {
          name: "日本網鮑 15頭",
          category: "鮑魚",
          unit: "斤",
          minQty: 3,
          yieldStd: 2.4,
          unitPrice: 12000,
          initialQty: 0,
        },
      },
    ],
  });

  assert.equal(intake.total, 30000);
  const restored = state.skus.find((s) => s.id === "sku-cold-start-001");
  assert.ok(restored);
  assert.equal(restored.theoreticalQty, 2.5);
  const countEntry = state.counts[0].items.find(
    (i) => i.skuId === "sku-cold-start-001"
  );
  assert.ok(countEntry);
  assert.equal(countEntry.actualQty, 2.5);
});

test("startSoak and finishSoak generate unique batch numbers and detect abnormal yield", async () => {
  const repo = new InMemorySeedRepository();

  const s1 = await repo.startSoak("maw-brazil-cod", 1.0);
  const s2 = await repo.startSoak("maw-brazil-cod", 2.0);
  assert.notEqual(s1.batch.batchNo, s2.batch.batchNo);
  assert.match(s1.batch.batchNo, /^FM-\d{4}/);
  assert.equal(s1.batch.wetWeight, null);

  // Brazil cod maw yieldStd = 4.0 -> 3.2x is < 3.6x (abnormal)
  const finishedAbnormal = await repo.finishSoak(s1.batch.id, 3.2);
  assert.equal(finishedAbnormal.yieldRate, 3.2);
  assert.equal(finishedAbnormal.isAbnormal, true);

  // 8.2 / 2.0 = 4.1x -> normal
  const finishedNormal = await repo.finishSoak(s2.batch.id, 8.2);
  assert.equal(finishedNormal.yieldRate, 4.1);
  assert.equal(finishedNormal.isAbnormal, false);

  // Already-finished batch must reject stale second finish from another device
  await assert.rejects(() => repo.finishSoak(s2.batch.id, 7.5), DomainValidationError);

  await assert.rejects(() => repo.startSoak("missing-sku", 1), DomainNotFoundError);
  await assert.rejects(() => repo.finishSoak("missing-batch", 3), DomainNotFoundError);
});

test("submitStockCount records snapshot and computes signed totalVariance", async () => {
  const repo = new InMemorySeedRepository();
  const snap = await repo.getSnapshot();

  // Set all items exact match except South African abalone +1.0斤 (+6800)
  const items = snap.skus.map((sku) => ({
    skuId: sku.id,
    actualQty:
      sku.id === "abalone-sa-20" ? sku.theoreticalQty + 1.0 : sku.theoreticalQty,
  }));

  const result = await repo.submitStockCount(items, "2026-11-24");
  assert.equal(result.totalVariance, 6800);
  assert.equal(result.count.date, "2026-11-24");

  await assert.rejects(
    () => repo.submitStockCount([{ skuId: "unknown-id", actualQty: 1 }]),
    DomainNotFoundError
  );
});

test("resetDemoData restores seed quantities while strictly incrementing version", async () => {
  const repo = new InMemorySeedRepository();
  await repo.startSoak("abalone-sa-20", 1.5);
  const beforeReset = await repo.getSnapshot();
  assert.equal(beforeReset.version, 2);
  assert.equal(beforeReset.soaks.length, 6);

  const afterReset = await repo.resetDemoData();
  assert.equal(afterReset.version, 3); // monotonic so polling clients detect reset!
  assert.equal(afterReset.soaks.length, 5);
  assert.equal(afterReset.skus[0].theoreticalQty, SEED_SKUS[0].theoreticalQty);
});
