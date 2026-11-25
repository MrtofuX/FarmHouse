import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { buildChatContext, renderChatSystemPrompt } from "./context-builder";
import { InMemorySeedRepository } from "./repository";

test("buildChatContext computes summary, latest intake metadata, soak yield, and sorted variances", async () => {
  const repo = new InMemorySeedRepository();
  const state = await repo.getSnapshot();
  const ctx = buildChatContext(state);

  assert.equal(ctx.summary.totalItems, state.skus.length);
  assert.ok(ctx.summary.totalStockValueHKD > 0);
  assert.equal(ctx.categorySummary.length, 4);
  assert.ok(ctx.intakes.length >= 2);

  // South African abalone has seed intake on 2026-11-14
  const sa = ctx.items.find((i) => i.id === "abalone-sa-20")!;
  assert.equal(sa.lastIntakeDate, "2026-11-14");
  assert.equal(sa.lastIntakeQty, 4);
  assert.equal(sa.lastIntakeUnitPriceHKD, 6800);

  // Abnormal batch FM-1110 flagged clearly
  const fm = ctx.soaks.find((s) => s.batchNo === "FM-1110")!;
  assert.equal(fm.isAbnormal, true);
  assert.equal(fm.yieldRate, 3.1);

  // Variances sorted by largest absolute HKD magnitude first (Japan Kanto sea cucumber -4900)
  assert.ok(ctx.latestStockCount !== null);
  assert.equal(ctx.latestStockCount.variances[0].itemName, "日本關東遼參");
  assert.equal(ctx.latestStockCount.variances[0].varianceValueHKD, -4900);
});

test("renderChatSystemPrompt injects ONLY the trailing {{TODAY}} and {{CONTEXT}} slots in prompts/chat.md", async () => {
  const template = fs.readFileSync(
    path.resolve(process.cwd(), "prompts/chat.md"),
    "utf-8"
  );
  const repo = new InMemorySeedRepository();
  const state = await repo.getSnapshot();

  const rendered = renderChatSystemPrompt(template, "2026-11-24", state);

  // Rule reference `{{CONTEXT}}` in prose must remain untouched (not replaced 4 times!)
  assert.ok(rendered.includes("只可以用 `{{CONTEXT}}` 入面嘅數據答"));
  // Trailing slots must be substituted
  assert.ok(rendered.includes("今日日期：2026-11-24"));
  assert.ok(rendered.includes('"totalStockValueHKD"'));
  assert.ok(!rendered.endsWith("{{CONTEXT}}"));

  // Verify JSON block was injected exactly once
  const occurrences = rendered.split('"totalStockValueHKD"').length - 1;
  assert.equal(occurrences, 1);
});
