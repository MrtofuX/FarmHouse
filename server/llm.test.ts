import test from "node:test";
import assert from "node:assert/strict";
import { isLlmConfigured } from "./config";
import { extractJsonObject, parseArkSseStream } from "./llm";

function streamFromChunks(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

test("extractJsonObject parses raw JSON, Markdown fences, and prose-wrapped JSON", () => {
  assert.equal(extractJsonObject('{"is_invoice":true,"items":[]}'), '{"is_invoice":true,"items":[]}');

  const fenced = '好的，以下係識別結果：\n```json\n{"is_invoice": true, "note": "含 } 引號"}\n```\n請核對。';
  assert.deepEqual(JSON.parse(extractJsonObject(fenced)!), {
    is_invoice: true,
    note: "含 } 引號",
  });

  const proseWrapped = '結果如下：{"a":1,"nested":{"b":"ok"}} 多謝！';
  assert.deepEqual(JSON.parse(extractJsonObject(proseWrapped)!), {
    a: 1,
    nested: { b: "ok" },
  });

  assert.equal(extractJsonObject("完全冇 JSON 內容"), null);
  assert.equal(extractJsonObject('{"unclosed": true'), null);
});

test("parseArkSseStream reconstructs split SSE chunks, skips reasoning_content, and stops at [DONE]", async () => {
  const stream = streamFromChunks([
    ": keepalive comment\n\n",
    'data: {"choices":[{"delta":{"reasoning_content":"內部思考中…"}}]}\n\n',
    'data: {"choices":[{"delta":{"con',
    'tent":"今個月花膠"}}]}\r\n\r\n',
    'data: malformed-json-should-be-ignored\n',
    'data: {"choices":[{"delta":{"content":"用咗 HK$42,000。"}}]}\n\n',
    "data: [DONE]\n\n",
    'data: {"choices":[{"delta":{"content":"should not appear after DONE"}}]}\n\n',
  ]);

  const received: string[] = [];
  for await (const delta of parseArkSseStream(stream)) {
    received.push(delta);
  }

  assert.deepEqual(received, ["今個月花膠", "用咗 HK$42,000。"]);
});

test("isLlmConfigured requires both ARK_API_KEY and ARK_MODEL to be non-placeholder values", () => {
  const prevKey = process.env.ARK_API_KEY;
  const prevModel = process.env.ARK_MODEL;

  try {
    delete process.env.ARK_API_KEY;
    delete process.env.ARK_MODEL;
    assert.equal(isLlmConfigured(), false);

    process.env.ARK_API_KEY = "MY_ARK_API_KEY";
    process.env.ARK_MODEL = "ep-2026-test";
    assert.equal(isLlmConfigured(), false);

    process.env.ARK_API_KEY = "real-key-123";
    process.env.ARK_MODEL = "MY_ARK_MODEL";
    assert.equal(isLlmConfigured(), false);

    process.env.ARK_API_KEY = "real-key-123";
    process.env.ARK_MODEL = "ep-2026-test";
    assert.equal(isLlmConfigured(), true);
  } finally {
    if (prevKey === undefined) delete process.env.ARK_API_KEY;
    else process.env.ARK_API_KEY = prevKey;

    if (prevModel === undefined) delete process.env.ARK_MODEL;
    else process.env.ARK_MODEL = prevModel;
  }
});
