import test from "node:test";
import assert from "node:assert/strict";
import {
  authenticateStaff,
  buildClearSessionCookie,
  buildSessionSetCookie,
  claimFirstRunCredentials,
  hashPasswordScrypt,
  isFirstRunSetupNeeded,
  parseCookieHeader,
  parseStaffAccounts,
  resetClaimedAccountForTest,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "./auth.ts";

test("DEMO_USERNAME and DEMO_PASSWORD authenticate cleanly and override fallback state", () => {
  const prevUser = process.env.DEMO_USERNAME;
  const prevPass = process.env.DEMO_PASSWORD;
  const prevStaff = process.env.STAFF_ACCOUNTS;
  process.env.DEMO_USERNAME = "farmhouse";
  process.env.DEMO_PASSWORD = "ClientDemo!2026";
  delete process.env.STAFF_ACCOUNTS;
  resetClaimedAccountForTest();

  try {
    assert.equal(isFirstRunSetupNeeded(), false);
    assert.deepEqual(authenticateStaff("FARMHOUSE", "ClientDemo!2026"), {
      username: "farmhouse",
      name: "farmhouse",
      role: "manager",
    });
    assert.equal(authenticateStaff("farmhouse", "wrong"), null);
    assert.equal(authenticateStaff("other", "ClientDemo!2026"), null);
  } finally {
    if (prevUser === undefined) delete process.env.DEMO_USERNAME;
    else process.env.DEMO_USERNAME = prevUser;
    if (prevPass === undefined) delete process.env.DEMO_PASSWORD;
    else process.env.DEMO_PASSWORD = prevPass;
    if (prevStaff === undefined) delete process.env.STAFF_ACCOUNTS;
    else process.env.STAFF_ACCOUNTS = prevStaff;
  }
});

test("parseStaffAccounts parses valid entries, normalizes roles, and skips malformed records", () => {
  const raw = JSON.stringify([
    { username: "mgr", password: "pw1", name: "陳經理", role: "manager" },
    { username: "kitchen", password: "pw2", name: "廚部", role: "unknown-role" },
    { username: "MGR", password: "dup", name: "Duplicate", role: "staff" },
    { username: "", password: "missing-user" },
    { username: "no-pass", password: "" },
  ]);

  const accounts = parseStaffAccounts(raw);
  assert.equal(accounts.length, 2);
  assert.deepEqual(accounts[0], {
    username: "mgr",
    password: "pw1",
    name: "陳經理",
    role: "manager",
  });
  assert.deepEqual(accounts[1], {
    username: "kitchen",
    password: "pw2",
    name: "廚部",
    role: "staff",
  });
  assert.deepEqual(parseStaffAccounts("not-valid-json"), []);
});

test("hashPasswordScrypt and verifyPassword support salted scrypt hashes and plaintext env values", () => {
  const hashed = hashPasswordScrypt("SecretPass!88");
  assert.ok(hashed.startsWith("scrypt:"));
  assert.equal(verifyPassword("SecretPass!88", hashed), true);
  assert.equal(verifyPassword("wrong-password", hashed), false);

  assert.equal(verifyPassword("plain-env-pw", "plain-env-pw"), true);
  assert.equal(verifyPassword("plain-env-pw", "other-pw"), false);
});

test("signSessionToken and verifySessionToken validate signature, expiry, and secret", () => {
  const secret = "unit-test-hmac-secret-abcdef123456";
  const user = { username: "farmhouse", name: "farmhouse", role: "manager" as const };
  const now = 1_700_000_000;

  const token = signSessionToken(user, secret, now, 604800);
  assert.deepEqual(verifySessionToken(token, secret, now + 100), user);

  // Wrong secret rejected
  assert.equal(verifySessionToken(token, "wrong-secret", now + 100), null);

  // Tampered payload rejected
  const [payloadPart, sigPart] = token.split(".");
  const tamperedPayload = Buffer.from(
    JSON.stringify({ sub: "farmhouse", name: "Hack", role: "manager", iat: now, exp: now + 999999 }),
    "utf8"
  ).toString("base64url");
  assert.equal(verifySessionToken(`${tamperedPayload}.${sigPart}`, secret, now + 100), null);
  assert.equal(verifySessionToken(`${payloadPart}.invalidsig`, secret, now + 100), null);

  // Expired token rejected
  assert.equal(verifySessionToken(token, secret, now + 604800), null);
  assert.equal(verifySessionToken(token, secret, now + 604801), null);
});

test("first-run preview claim locks after first claim and is overridden by DEMO_USERNAME/DEMO_PASSWORD", () => {
  const prevUser = process.env.DEMO_USERNAME;
  const prevPass = process.env.DEMO_PASSWORD;
  const prevAccounts = process.env.STAFF_ACCOUNTS;
  delete process.env.DEMO_USERNAME;
  delete process.env.DEMO_PASSWORD;
  delete process.env.STAFF_ACCOUNTS;
  resetClaimedAccountForTest();

  try {
    assert.equal(isFirstRunSetupNeeded(), true);

    const claimed = claimFirstRunCredentials({
      username: "demo",
      password: "StrongPassword123",
    });
    assert.deepEqual(claimed, {
      username: "demo",
      name: "demo",
      role: "manager",
    });

    // Second claim is rejected
    assert.equal(isFirstRunSetupNeeded(), false);
    assert.equal(
      claimFirstRunCredentials({
        username: "attacker",
        password: "Password999",
      }),
      null
    );

    // Authenticates against claimed demo credential
    assert.deepEqual(authenticateStaff("DEMO", "StrongPassword123"), claimed);
    assert.equal(authenticateStaff("demo", "wrong"), null);

    // Configuring DEMO_USERNAME/DEMO_PASSWORD overrides claimed fallback immediately
    process.env.DEMO_USERNAME = "client";
    process.env.DEMO_PASSWORD = "ClientPassword1";
    assert.equal(isFirstRunSetupNeeded(), false);
    assert.equal(authenticateStaff("demo", "StrongPassword123"), null);
    assert.deepEqual(authenticateStaff("client", "ClientPassword1"), {
      username: "client",
      name: "client",
      role: "manager",
    });
  } finally {
    resetClaimedAccountForTest();
    if (prevUser === undefined) delete process.env.DEMO_USERNAME;
    else process.env.DEMO_USERNAME = prevUser;
    if (prevPass === undefined) delete process.env.DEMO_PASSWORD;
    else process.env.DEMO_PASSWORD = prevPass;
    if (prevAccounts === undefined) delete process.env.STAFF_ACCOUNTS;
    else process.env.STAFF_ACCOUNTS = prevAccounts;
  }
});

test("cookie helpers emit HttpOnly Secure SameSite=None Partitioned attributes and round-trip parse", () => {
  const setCookie = buildSessionSetCookie("abc.def", 604800);
  assert.match(setCookie, new RegExp(`^${SESSION_COOKIE_NAME}=abc\\.def;`));
  assert.ok(setCookie.includes("HttpOnly"));
  assert.ok(setCookie.includes("Secure"));
  assert.ok(setCookie.includes("SameSite=None"));
  assert.ok(setCookie.includes("Partitioned"));
  assert.ok(setCookie.includes("Max-Age=604800"));

  const clearCookie = buildClearSessionCookie();
  assert.ok(clearCookie.includes("Max-Age=0"));
  assert.ok(clearCookie.includes("HttpOnly"));

  const parsed = parseCookieHeader(`other=1; ${SESSION_COOKIE_NAME}=abc.def; third=x%20y`);
  assert.equal(parsed[SESSION_COOKIE_NAME], "abc.def");
  assert.equal(parsed.third, "x y");
});
