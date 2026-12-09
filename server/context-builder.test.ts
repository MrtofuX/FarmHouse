import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { buildChatContext, renderChatSystemPrompt } from "./context-builder";
import { InMemorySeedRepository } from "./repository";

test("buildChatContext computes 11-category and 3-account summary plus live intake, soak, and variance metadata", async () => {
  const repo = new InMemorySeedRepository();

  // Record a real intake, an abnormal soak batch, and a stock count with variance
  const { state: afterIntake } = await repo.addIntake({
    supplier: "永利海味批發",
    date: "2026-11-14",
    source: "manual",
    lines: [
      {
        skuId: "sku-005",
        rawName: "南非乾鮑",
        qty: 4,
        unit: "斤",
        unitPrice: 6800,
        confidence: 1,
      },
    ],
  });
  const soakStarted = await repo.startSoak("sku-018", 1.0);
  await repo.finishSoak(soakStarted.batch.id, 3.1); // yieldStd 4.0 -> abnormal

  await repo.submitStockCount(
    afterIntake.skus.map((s) => ({
      skuId: s.id,
      actualQty: s.id === "sku-005" ? 3.5 : s.theoreticalQty, // -0.5 * 6800 = -3400
    })),
    "2026-11-20",
    false
  );

  const state = await repo.getSnapshot();
  const ctx = buildChatContext(state);

  assert.equal(ctx.summary.totalItems, 59);
  assert.equal(ctx.summary.totalStockValueHKD, 27200);
  assert.equal(ctx.categorySummary.length, 11);
  assert.equal(ctx.accountSummary.length, 14);
  assert.equal(ctx.intakes.length, 1);

  const item005 = ctx.items.find((i) => i.id === "sku-005")!;
  assert.equal(item005.lastIntakeDate, "2026-11-14");
  assert.equal(item005.lastIntakeQty, 4);
  assert.equal(item005.lastIntakeUnitPriceHKD, 6800);
  assert.equal(item005.accountId, "50021");

  const fm = ctx.soaks[0];
  assert.equal(fm.isAbnormal, true);
  assert.equal(fm.yieldRate, 3.1);

  assert.ok(ctx.latestStockCount !== null);
  assert.equal(ctx.latestStockCount.variances[0].itemName, item005.name);
  assert.equal(ctx.latestStockCount.variances[0].varianceValueHKD, -3400);
});

test("renderChatSystemPrompt injects ONLY the trailing {{TODAY}} and {{CONTEXT}} slots in prompts/chat.md", async () => {
  const template = fs.readFileSync(
    path.resolve(process.cwd(), "prompts/chat.md"),
    "utf-8"
  );
  const repo = new InMemorySeedRepository();
  const state = await repo.getSnapshot();

  const rendered = renderChatSystemPrompt(template, "2026-11-24", state);

  // Rule reference `{{CONTEXT}}` in prose must remain untouched
  assert.ok(rendered.includes("只可以用 `{{CONTEXT}}` 入面嘅數據答"));
  // Trailing slots must be substituted
  assert.ok(rendered.includes("今日日期：2026-11-24"));
  assert.ok(rendered.includes('"totalStockValueHKD"'));
  assert.ok(rendered.includes('"accountSummary"'));
  assert.ok(!rendered.endsWith("{{CONTEXT}}"));

  // Verify JSON block was injected exactly once
  const occurrences = rendered.split('"totalStockValueHKD"').length - 1;
  assert.equal(occurrences, 1);
});
