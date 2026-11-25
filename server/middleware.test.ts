import test from "node:test";
import assert from "node:assert/strict";
import type express from "express";
import { verifyDemoPasscode } from "./middleware";

function mockRequest(headers: Record<string, string | undefined>): express.Request {
  return {
    header(name: string) {
      return headers[name.toLowerCase()];
    },
  } as unknown as express.Request;
}

test("verifyDemoPasscode allows open access when DEMO_PASSCODE is empty", () => {
  const prev = process.env.DEMO_PASSCODE;
  process.env.DEMO_PASSCODE = "";
  try {
    assert.equal(verifyDemoPasscode(mockRequest({})), true);
  } finally {
    if (prev === undefined) delete process.env.DEMO_PASSCODE;
    else process.env.DEMO_PASSCODE = prev;
  }
});

test("verifyDemoPasscode enforces exact constant-time match when DEMO_PASSCODE is set", () => {
  const prev = process.env.DEMO_PASSCODE;
  process.env.DEMO_PASSCODE = "farmhouse-2026";
  try {
    assert.equal(verifyDemoPasscode(mockRequest({})), false);
    assert.equal(verifyDemoPasscode(mockRequest({ "x-demo-passcode": "wrong" })), false);
    assert.equal(verifyDemoPasscode(mockRequest({ "x-demo-passcode": "farmhouse-2026" })), true);
    assert.equal(verifyDemoPasscode(mockRequest({ "x-demo-passcode": "  farmhouse-2026  " })), true);
  } finally {
    if (prev === undefined) delete process.env.DEMO_PASSCODE;
    else process.env.DEMO_PASSCODE = prev;
  }
});
