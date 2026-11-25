import test from "node:test";
import assert from "node:assert/strict";
import { parseAssistantChart, toRechartsData } from "./chart-parser";

test("parseAssistantChart returns plain prose untouched when no chart tag exists", () => {
  const res = parseAssistantChart("花膠而家仲有 4.2斤，大約值 $12,600。");
  assert.equal(res.text, "花膠而家仲有 4.2斤，大約值 $12,600。");
  assert.equal(res.chart, null);
  assert.equal(res.isChartPending, false);
  assert.equal(res.chartError, false);
});

test("parseAssistantChart extracts valid <chart> block and transforms for Recharts", () => {
  const reply = `花膠近三個月用量持續上升。\n\n<chart>\n{ "type": "line", "title": "花膠月用量", "x": ["9月", "10月", "11月"], "series": [{ "name": "花膠用量(斤)", "data": [3.2, 4.1, 3.8] }] }\n</chart>`;
  const res = parseAssistantChart(reply);

  assert.equal(res.text, "花膠近三個月用量持續上升。");
  assert.equal(res.isChartPending, false);
  assert.equal(res.chartError, false);
  assert.ok(res.chart !== null);
  assert.equal(res.chart.type, "line");
  assert.equal(res.chart.title, "花膠月用量");
  assert.deepEqual(toRechartsData(res.chart), [
    { label: "9月", "花膠用量(斤)": 3.2 },
    { label: "10月", "花膠用量(斤)": 4.1 },
    { label: "11月", "花膠用量(斤)": 3.8 },
  ]);
});

test("parseAssistantChart tolerates markdown json fences inside <chart>", () => {
  const reply = `各類庫存比較如下：\n<chart>\n\`\`\`json\n{"type":"bar","title":"各類庫存值","x":["鮑魚","花膠"],"series":[{"name":"HKD","data":[167820,75680]}]}\n\`\`\`\n</chart>`;
  const res = parseAssistantChart(reply);
  assert.equal(res.text, "各類庫存比較如下：");
  assert.equal(res.chart?.type, "bar");
  assert.equal(res.chartError, false);
});

test("parseAssistantChart hides unclosed <chart> tag while streaming", () => {
  const partial1 = `花膠庫存如下：\n<chart>\n{ "type": "bar", "title": "花膠`;
  const res1 = parseAssistantChart(partial1);
  assert.equal(res1.text, "花膠庫存如下：");
  assert.equal(res1.chart, null);
  assert.equal(res1.isChartPending, true);
  assert.equal(res1.chartError, false);

  const partial2 = `花膠庫存如下：\n<cha`;
  const res2 = parseAssistantChart(partial2);
  assert.equal(res2.text, "花膠庫存如下：");
  assert.equal(res2.isChartPending, true);
});

test("parseAssistantChart safely degrades on malformed JSON or mismatched series length", () => {
  const badJson = `摘要文字\n<chart>{ bad json }</chart>`;
  const r1 = parseAssistantChart(badJson);
  assert.equal(r1.text, "摘要文字");
  assert.equal(r1.chart, null);
  assert.equal(r1.chartError, true);

  const mismatchedLen = `摘要文字\n<chart>{"type":"bar","title":"測試","x":["1月","2月"],"series":[{"name":"金額","data":[100]}]}</chart>`;
  const r2 = parseAssistantChart(mismatchedLen);
  assert.equal(r2.text, "摘要文字");
  assert.equal(r2.chart, null);
  assert.equal(r2.chartError, true);

  const invalidType = `摘要文字\n<chart>{"type":"pie","title":"測試","x":["A"],"series":[{"name":"值","data":[1]}]}</chart>`;
  const r3 = parseAssistantChart(invalidType);
  assert.equal(r3.chart, null);
  assert.equal(r3.chartError, true);
});
