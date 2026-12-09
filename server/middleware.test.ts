import test from "node:test";
import assert from "node:assert/strict";
import type express from "express";
import {
  buildSessionSetCookie,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "./auth.ts";
import { requireAuth, requireRole, verifyCsrfRequest } from "./middleware.ts";

function createMockReq(opts: {
  method?: string;
  headers?: Record<string, string | undefined>;
}): express.Request {
  const normalized: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(opts.headers ?? {})) {
    normalized[k.toLowerCase()] = v;
  }
  return {
    method: opts.method ?? "GET",
    headers: normalized,
    header(name: string) {
      return normalized[name.toLowerCase()];
    },
  } as unknown as express.Request;
}

function createMockRes() {
  let statusCode = 200;
  let body: unknown = undefined;
  const res = {
    locals: {} as Record<string, unknown>,
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  };
  return {
    res: res as unknown as express.Response,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

test("requireAuth rejects requests without a valid session cookie", () => {
  const req = createMockReq({});
  const mock = createMockRes();
  let nextCalled = false;

  requireAuth(req, mock.res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(mock.getStatus(), 401);
});

test("requireAuth attaches verified user to res.locals and calls next", () => {
  const prevSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "test-middleware-secret-0123456789";
  try {
    const token = signSessionToken(
      { username: "mgr1", name: "陳經理", role: "manager" },
      process.env.AUTH_SECRET
    );
    const cookiePair = buildSessionSetCookie(token).split(";")[0];
    assert.ok(cookiePair.startsWith(`${SESSION_COOKIE_NAME}=`));

    const req = createMockReq({ headers: { cookie: cookiePair } });
    const mock = createMockRes();
    let nextCalled = false;

    requireAuth(req, mock.res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.deepEqual(mock.res.locals.user, {
      username: "mgr1",
      name: "陳經理",
      role: "manager",
    });
  } finally {
    if (prevSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevSecret;
  }
});

test("requireRole('manager') blocks staff with 403 and allows manager", () => {
  const guard = requireRole("manager");

  // Staff blocked
  const staffRes = createMockRes();
  staffRes.res.locals.user = { username: "staff1", name: "阿明", role: "staff" };
  let staffNext = false;
  guard(createMockReq({ method: "POST" }), staffRes.res, () => {
    staffNext = true;
  });
  assert.equal(staffNext, false);
  assert.equal(staffRes.getStatus(), 403);

  // Manager allowed
  const mgrRes = createMockRes();
  mgrRes.res.locals.user = { username: "mgr1", name: "陳經理", role: "manager" };
  let mgrNext = false;
  guard(createMockReq({ method: "POST" }), mgrRes.res, () => {
    mgrNext = true;
  });
  assert.equal(mgrNext, true);
});

test("verifyCsrfRequest enforces custom header or same-origin host on POST", () => {
  // GET always passes
  let getNext = false;
  verifyCsrfRequest(createMockReq({ method: "GET" }), createMockRes().res, () => {
    getNext = true;
  });
  assert.equal(getNext, true);

  // POST with X-Requested-With passes
  let headerNext = false;
  verifyCsrfRequest(
    createMockReq({ method: "POST", headers: { "x-requested-with": "fetch" } }),
    createMockRes().res,
    () => {
      headerNext = true;
    }
  );
  assert.equal(headerNext, true);

  // POST with matching Origin and Host passes
  let originNext = false;
  verifyCsrfRequest(
    createMockReq({
      method: "POST",
      headers: {
        origin: "https://farm-house-mocha.vercel.app",
        "x-forwarded-host": "farm-house-mocha.vercel.app",
      },
    }),
    createMockRes().res,
    () => {
      originNext = true;
    }
  );
  assert.equal(originNext, true);

  // POST with mismatched Origin and no custom header fails with 403
  const badRes = createMockRes();
  let badNext = false;
  verifyCsrfRequest(
    createMockReq({
      method: "POST",
      headers: {
        origin: "https://evil.example.com",
        host: "farm-house-mocha.vercel.app",
      },
    }),
    badRes.res,
    () => {
      badNext = true;
    }
  );
  assert.equal(badNext, false);
  assert.equal(badRes.getStatus(), 403);
});
