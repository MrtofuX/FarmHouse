import test from "node:test";
import assert from "node:assert/strict";
import { totalVarianceValue } from "../src/lib/calc";
import { SEED_SKUS } from "../src/lib/data/seed";
import { DomainNotFoundError, DomainValidationError } from "./middleware";
import { InMemorySeedRepository } from "./repository";

test("InMemorySeedRepository hydrates 59 real CSV SKUs and returns deep-cloned snapshots", async () => {
  const repo = new InMemorySeedRepository();
  const snap1 = await repo.getSnapshot();

  assert.equal(snap1.version, 1);
  assert.equal(snap1.skus.length, 59);
  assert.equal(snap1.skus.length, SEED_SKUS.length);
  assert.equal(snap1.soaks.length, 0);
  assert.equal(snap1.counts.length, 0);
  assert.ok(snap1.suppliers.length > 0);

  // Mutating returned snapshot must not corrupt repository state
  snap1.skus[0].theoreticalQty = 9999;
  const snap2 = await repo.getSnapshot();
  assert.equal(snap2.skus[0].theoreticalQty, 0);
});

test("createSku derives GL account metadata, adds item, and rejects duplicate names", async () => {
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
  assert.equal(sku.accountId, "50021");
  assert.equal(sku.summaryType, "ABL");
  assert.ok(sku.itemCode.length > 0);

  const snap = await repo.getSnapshot();
  assert.equal(snap.skus.length, SEED_SKUS.length + 1);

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

test("updateSku updates qty, price, minQty, and recalculates GL metadata on category change", async () => {
  const repo = new InMemorySeedRepository();
  const { sku, version } = await repo.updateSku("sku-005", {
    theoreticalQty: 6.5,
    unitPrice: 6800,
    minQty: 3,
  });

  assert.equal(version, 2);
  assert.equal(sku.theoreticalQty, 6.5);
  assert.equal(sku.unitPrice, 6800);
  assert.equal(sku.minQty, 3);

  const moved = await repo.updateSku("sku-005", {
    category: "酒類",
    unit: "樽",
  });
  assert.equal(moved.sku.accountId, "50050");
  assert.equal(moved.sku.summaryType, "WIN");
  assert.equal(moved.sku.unit, "樽");

  await assert.rejects(
    () => repo.updateSku("missing-sku", { unitPrice: 100 }),
    DomainNotFoundError
  );
});

test("addIntake atomically updates stock, price, and count baseline without false variance", async () => {
  const repo = new InMemorySeedRepository();
  // Seed a unitPrice and initial stock count baseline first
  await repo.updateSku("sku-005", { theoreticalQty: 5, unitPrice: 6800 });
  const initialSnap = await repo.getSnapshot();
  await repo.submitStockCount(
    initialSnap.skus.map((s) => ({ skuId: s.id, actualQty: s.theoreticalQty })),
    "2026-11-23"
  );

  const before = await repo.getSnapshot();
  const varianceBefore = totalVarianceValue(before.skus, before.counts[0]);
  const targetBefore = before.skus.find((s) => s.id === "sku-005")!;

  const { intake, state } = await repo.addIntake({
    supplier: "永利海味批發",
    invoiceNo: "INV-TEST-01",
    date: "2026-11-24",
    source: "manual",
    lines: [
      {
        skuId: "sku-005",
        rawName: targetBefore.name,
        qty: 3.0,
        unit: targetBefore.unit,
        unitPrice: 6800,
        confidence: 1,
      },
    ],
  });

  assert.equal(intake.total, 3.0 * 6800);
  const targetAfter = state.skus.find((s) => s.id === "sku-005")!;
  assert.equal(targetAfter.theoreticalQty, 8.0);

  // Incoming delivery must NOT create artificial stock-count loss
  const varianceAfter = totalVarianceValue(state.skus, state.counts[0]);
  assert.equal(varianceAfter, varianceBefore);

  // Unknown SKU rejects atomically without mutating valid lines in the same request
  const qtyBeforeFail = targetAfter.theoreticalQty;
  await assert.rejects(
    () =>
      repo.addIntake({
        supplier: "測試",
        source: "manual",
        lines: [
          {
            skuId: "sku-005",
            rawName: targetBefore.name,
            qty: 5,
            unit: targetBefore.unit,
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
    afterFail.skus.find((s) => s.id === "sku-005")!.theoreticalQty,
    qtyBeforeFail
  );
});

test("addIntake recovers newly created SKU via skuSnapshot after serverless cold start", async () => {
  const coldRepo = new InMemorySeedRepository();
  const { intake, state } = await coldRepo.addIntake({
    supplier: "永利海味批發",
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
  assert.equal(restored.accountId, "50021");
});

test("startSoak and finishSoak generate unique batch numbers and detect abnormal yield", async () => {
  const repo = new InMemorySeedRepository();
  // sku-018 is 花膠 (yieldStd = 4.0)
  const s1 = await repo.startSoak("sku-018", 1.0);
  const s2 = await repo.startSoak("sku-018", 2.0);
  assert.notEqual(s1.batch.batchNo, s2.batch.batchNo);
  assert.match(s1.batch.batchNo, /^FM-\d{4}/);
  assert.equal(s1.batch.wetWeight, null);

  // yieldStd = 4.0 -> 3.2x is < 3.6x (abnormal)
  const finishedAbnormal = await repo.finishSoak(s1.batch.id, 3.2);
  assert.equal(finishedAbnormal.yieldRate, 3.2);
  assert.equal(finishedAbnormal.isAbnormal, true);

  // 8.2 / 2.0 = 4.1x -> normal
  const finishedNormal = await repo.finishSoak(s2.batch.id, 8.2);
  assert.equal(finishedNormal.yieldRate, 4.1);
  assert.equal(finishedNormal.isAbnormal, false);

  // Already-finished batch must reject stale second finish
  await assert.rejects(() => repo.finishSoak(s2.batch.id, 7.5), DomainValidationError);

  await assert.rejects(() => repo.startSoak("missing-sku", 1), DomainNotFoundError);
  await assert.rejects(() => repo.finishSoak("missing-batch", 3), DomainNotFoundError);
});

test("submitStockCount records snapshot, computes signed totalVariance, and optionally syncs theoreticalQty", async () => {
  const repo = new InMemorySeedRepository();
  await repo.updateSku("sku-005", { theoreticalQty: 10, unitPrice: 6800 });
  const snap = await repo.getSnapshot();

  const items = snap.skus.map((sku) => ({
    skuId: sku.id,
    actualQty: sku.id === "sku-005" ? 11.0 : sku.theoreticalQty,
  }));

  const result = await repo.submitStockCount(items, "2026-11-24", false);
  assert.equal(result.totalVariance, 6800);
  assert.equal(result.count.date, "2026-11-24");
  // syncTheoretical=false keeps theoreticalQty at 10
  const afterUnsynced = await repo.getSnapshot();
  assert.equal(
    afterUnsynced.skus.find((s) => s.id === "sku-005")!.theoreticalQty,
    10
  );

  // syncTheoretical=true updates theoreticalQty to counted actualQty
  await repo.submitStockCount(items, "2026-11-25", true);
  const afterSynced = await repo.getSnapshot();
  assert.equal(
    afterSynced.skus.find((s) => s.id === "sku-005")!.theoreticalQty,
    11
  );

  await assert.rejects(
    () => repo.submitStockCount([{ skuId: "unknown-id", actualQty: 1 }]),
    DomainNotFoundError
  );
});

test("resetDemoData restores 59 zero-baseline SKUs while strictly incrementing version", async () => {
  const repo = new InMemorySeedRepository();
  await repo.updateSku("sku-005", { theoreticalQty: 5, unitPrice: 4000 });
  await repo.startSoak("sku-018", 1.5);
  const beforeReset = await repo.getSnapshot();
  assert.equal(beforeReset.version, 3);
  assert.equal(beforeReset.soaks.length, 1);

  const afterReset = await repo.resetDemoData();
  assert.equal(afterReset.version, 4);
  assert.equal(afterReset.soaks.length, 0);
  assert.equal(afterReset.skus.length, 59);
  assert.equal(afterReset.skus.find((s) => s.id === "sku-005")!.theoreticalQty, 0);
});

test("addIntake preserves 2-decimal HKD totals and supports $0 unpriced_monthly confirmation", async () => {
  const repo = new InMemorySeedRepository();

  // 1. 錦興粉麵廠 (#2612000044) decimal pricing: 5 * 6.6 + 1 * 24.2 = 57.2
  const { sku: riceNoodle } = await repo.createSku({
    itemCode: "AHF1-1",
    name: "炒河粉",
    category: "糧油雜貨",
    unit: "斤",
    minQty: 0,
    yieldStd: 1,
    unitPrice: 6.6,
    initialQty: 0,
  });
  const { sku: wontonSkin } = await repo.createSku({
    itemCode: "DLP1-1",
    name: "錦鹵皮(方)",
    category: "糧油雜貨",
    unit: "包",
    minQty: 0,
    yieldStd: 1,
    unitPrice: 24.2,
    initialQty: 0,
  });
  assert.equal(riceNoodle.accountId, "50020");

  const kamHingIntake = await repo.addIntake({
    supplier: "錦興粉麵廠",
    invoiceNo: "2612000044",
    date: "2026-12-01",
    source: "ocr",
    lines: [
      {
        skuId: riceNoodle.id,
        rawName: "炒河粉",
        qty: 5,
        unit: "斤",
        unitPrice: 6.6,
        confidence: 0.96,
      },
      {
        skuId: wontonSkin.id,
        rawName: "錦鹵皮(方)",
        qty: 1,
        unit: "包",
        unitPrice: 24.2,
        confidence: 0.96,
      },
    ],
  });
  assert.equal(kamHingIntake.intake.total, 57.2);
  assert.equal(
    kamHingIntake.state.skus.find((s) => s.id === riceNoodle.id)!.unitPrice,
    6.6
  );

  // 2. 香港坤泰雞鴨 (#286263) unpriced_monthly ($0 confirmation records qty without clobbering a later positive price)
  const { sku: chicken } = await repo.createSku({
    name: "鮮雞",
    category: "肉類禽畜",
    unit: "隻",
    minQty: 0,
    yieldStd: 1,
    unitPrice: 0,
    initialQty: 0,
  });
  assert.equal(chicken.accountId, "50000");

  const kwanTaiIntake = await repo.addIntake({
    supplier: "香港坤泰雞鴨",
    invoiceNo: "286263",
    date: "2026-12-02",
    source: "ocr",
    lines: [
      {
        skuId: chicken.id,
        rawName: "鮮雞",
        qty: 4,
        unit: "隻",
        unitPrice: 0,
        confidence: 0.65,
      },
    ],
  });
  assert.equal(kwanTaiIntake.intake.total, 0);
  const chickenAfter = kwanTaiIntake.state.skus.find((s) => s.id === chicken.id)!;
  assert.equal(chickenAfter.theoreticalQty, 4);
  assert.equal(chickenAfter.unitPrice, 0);
});

