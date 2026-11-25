import test from "node:test";
import assert from "node:assert/strict";
import { convertQuantityAndPrice, isWeightUnit, normalizeUnit } from "./units";

test("normalizeUnit handles HK handwritten variants and English aliases", () => {
  assert.equal(normalizeUnit("両"), "兩");
  assert.equal(normalizeUnit("两"), "兩");
  assert.equal(normalizeUnit(" 斤 "), "斤");
  assert.equal(normalizeUnit("KG"), "kg");
  assert.equal(normalizeUnit("公斤"), "kg");
  assert.equal(normalizeUnit("g"), "克");
  assert.equal(normalizeUnit("只"), "隻");
  assert.equal(normalizeUnit("tin"), "罐");
  assert.equal(normalizeUnit(""), null);
  assert.equal(normalizeUnit(null), null);
});

test("isWeightUnit distinguishes weight units from count units", () => {
  assert.equal(isWeightUnit("斤"), true);
  assert.equal(isWeightUnit("両"), true);
  assert.equal(isWeightUnit("kg"), true);
  assert.equal(isWeightUnit("g"), true);
  assert.equal(isWeightUnit("隻"), false);
  assert.equal(isWeightUnit("罐"), false);
  assert.equal(isWeightUnit("包"), false);
});

test("convertQuantityAndPrice converts 兩/両 to 斤 with linked unit price (1斤 = 16兩)", () => {
  const res = convertQuantityAndPrice({
    qty: 8,
    unitPrice: 250,
    fromUnit: "両",
    toUnit: "斤",
  });
  assert.equal(res.compatible, true);
  assert.equal(res.converted, true);
  assert.equal(res.unit, "斤");
  assert.equal(res.qty, 0.5);
  assert.equal(res.unitPrice, 4000);
  assert.equal(res.warning, null);
  // Monetary total invariant: 8 * 250 === 0.5 * 4000 === 2000
  assert.equal(res.qty! * res.unitPrice!, 2000);
});

test("convertQuantityAndPrice converts kg and g to HK 斤 (1斤 = 600g)", () => {
  const fromKg = convertQuantityAndPrice({
    qty: 1.2,
    unitPrice: 5000,
    fromUnit: "kg",
    toUnit: "斤",
  });
  assert.equal(fromKg.compatible, true);
  assert.equal(fromKg.converted, true);
  assert.equal(fromKg.qty, 2);
  assert.equal(fromKg.unitPrice, 3000);
  assert.equal(fromKg.qty! * fromKg.unitPrice!, 6000);

  const fromGram = convertQuantityAndPrice({
    qty: 300,
    unitPrice: 6,
    fromUnit: "g",
    toUnit: "斤",
  });
  assert.equal(fromGram.compatible, true);
  assert.equal(fromGram.converted, true);
  assert.equal(fromGram.qty, 0.5);
  assert.equal(fromGram.unitPrice, 3600);
});

test("convertQuantityAndPrice preserves exact unit match without marking converted", () => {
  const sameWeight = convertQuantityAndPrice({
    qty: 2.5,
    unitPrice: 6800,
    fromUnit: "斤",
    toUnit: "斤",
  });
  assert.equal(sameWeight.compatible, true);
  assert.equal(sameWeight.converted, false);
  assert.equal(sameWeight.qty, 2.5);
  assert.equal(sameWeight.unitPrice, 6800);

  const sameCount = convertQuantityAndPrice({
    qty: 10,
    unitPrice: 320,
    fromUnit: "只",
    toUnit: "隻",
  });
  assert.equal(sameCount.compatible, true);
  assert.equal(sameCount.converted, false);
  assert.equal(sameCount.unit, "隻");
});

test("convertQuantityAndPrice preserves null blurry numbers cleanly", () => {
  const res = convertQuantityAndPrice({
    qty: 16,
    unitPrice: null,
    fromUnit: "兩",
    toUnit: "斤",
  });
  assert.equal(res.compatible, true);
  assert.equal(res.converted, true);
  assert.equal(res.qty, 1);
  assert.equal(res.unitPrice, null);
});

test("convertQuantityAndPrice flags incompatible count-vs-weight units without guessing", () => {
  const res = convertQuantityAndPrice({
    qty: 6,
    unitPrice: 480,
    fromUnit: "罐",
    toUnit: "斤",
  });
  assert.equal(res.compatible, false);
  assert.equal(res.converted, false);
  assert.equal(res.qty, 6);
  assert.equal(res.unit, "罐");
  assert.equal(res.unitPrice, 480);
  assert.match(res.warning ?? "", /無法自動換算/);
});

test("convertQuantityAndPrice warns when invoice omits unit", () => {
  const res = convertQuantityAndPrice({
    qty: 2,
    unitPrice: 3800,
    fromUnit: null,
    toUnit: "斤",
  });
  assert.equal(res.compatible, false);
  assert.equal(res.unit, "斤");
  assert.match(res.warning ?? "", /未列明單位/);
});
