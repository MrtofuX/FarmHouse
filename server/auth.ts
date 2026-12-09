import crypto from "node:crypto";
import { STAFF_ROLES, type AuthUser, type StaffRole } from "../src/lib/schemas.ts";
import { getServerConfig, SESSION_MAX_AGE_SECONDS } from "./config.ts";

export const SESSION_COOKIE_NAME = "farmhouse_session";

export interface StaffAccountRecord {
  username: string;
  password: string; // Plaintext env string or "scrypt:<saltHex>:<hashHex>"
  name: string;
  role: StaffRole;
}

interface SignedSessionPayload {
  sub: string;
  name: string;
  role: StaffRole;
  iat: number;
  exp: number;
}

// One-time in-memory demo credential claimed in preview when env vars are unset
let claimedDemoAccount: StaffAccountRecord | null = null;

function sha256Digest(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!password || !stored) return false;

  if (stored.startsWith("scrypt:")) {
    const parts = stored.split(":");
    if (parts.length !== 3) return false;
    const [, salt, keyHex] = parts;
    if (!salt || !keyHex || keyHex.length % 2 !== 0) return false;
    try {
      const expected = Buffer.from(keyHex, "hex");
      const actual = crypto.scryptSync(password, salt, expected.length);
      if (actual.length !== expected.length) return false;
      return crypto.timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }

  return crypto.timingSafeEqual(sha256Digest(password), sha256Digest(stored));
}

function isValidRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

/**
 * Parses optional STAFF_ACCOUNTS JSON array from server environment.
 * Invalid entries are skipped safely so one typo never crashes the server.
 */
export function parseStaffAccounts(raw: string): StaffAccountRecord[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    console.error("[auth] STAFF_ACCOUNTS is not valid JSON");
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  const result: StaffAccountRecord[] = [];
  const seen = new Set<string>();

  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const username = typeof rec.username === "string" ? rec.username.trim() : "";
    const password = typeof rec.password === "string" ? rec.password : "";
    const name =
      typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : username;
    const role: StaffRole = isValidRole(rec.role) ? rec.role : "staff";

    if (!username || !password) continue;
    const key = username.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    result.push({ username, password, name, role });
  }

  return result;
}

function getEnvDemoAccount(): StaffAccountRecord | null {
  const { demoUsername, demoPassword } = getServerConfig();
  if (!demoUsername || !demoPassword) return null;
  return {
    username: demoUsername,
    password: demoPassword,
    name: demoUsername,
    role: "manager",
  };
}

export function getActiveStaffAccounts(): StaffAccountRecord[] {
  // Primary simple demo credentials via DEMO_USERNAME + DEMO_PASSWORD
  const demoAccount = getEnvDemoAccount();
  if (demoAccount) {
    return [demoAccount];
  }

  // Optional archived multi-account JSON list if configured
  const envAccounts = parseStaffAccounts(getServerConfig().staffAccountsRaw);
  if (envAccounts.length > 0) {
    return envAccounts;
  }

  return claimedDemoAccount ? [claimedDemoAccount] : [];
}

export function isFirstRunSetupNeeded(): boolean {
  if (getEnvDemoAccount()) return false;
  if (parseStaffAccounts(getServerConfig().staffAccountsRaw).length > 0) {
    return false;
  }
  return claimedDemoAccount === null;
}

export function claimFirstRunCredentials(input: {
  username: string;
  password: string;
}): AuthUser | null {
  if (!isFirstRunSetupNeeded()) {
    return null;
  }

  const trimmedUsername = input.username.trim();
  const record: StaffAccountRecord = {
    username: trimmedUsername,
    name: trimmedUsername,
    password: hashPasswordScrypt(input.password),
    role: "manager",
  };
  claimedDemoAccount = record;

  return {
    username: record.username,
    name: record.name,
    role: record.role,
  };
}

export function resetClaimedAccountForTest(): void {
  claimedDemoAccount = null;
}

export function authenticateStaff(
  username: string,
  password: string
): AuthUser | null {
  const normalized = username.trim().toLowerCase();
  if (!normalized || !password) return null;

  const accounts = getActiveStaffAccounts();
  const matched = accounts.find(
    (acc) => acc.username.toLowerCase() === normalized
  );
  if (!matched) {
    // Constant-time dummy comparison to avoid username-existence timing leaks
    verifyPassword(password, "dummy-non-matching-secret-placeholder");
    return null;
  }

  if (!verifyPassword(password, matched.password)) {
    return null;
  }

  return {
    username: matched.username,
    name: matched.name,
    role: matched.role,
  };
}

function hmacSign(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("base64url");
}

export function signSessionToken(
  user: AuthUser,
  secret: string = getServerConfig().authSecret,
  nowSec: number = Math.floor(Date.now() / 1000),
  ttlSec: number = SESSION_MAX_AGE_SECONDS
): string {
  const payload: SignedSessionPayload = {
    sub: user.username,
    name: user.name,
    role: user.role,
    iat: nowSec,
    exp: nowSec + ttlSec,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const signature = hmacSign(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(
  token: string,
  secret: string = getServerConfig().authSecret,
  nowSec: number = Math.floor(Date.now() / 1000)
): AuthUser | null {
  if (!token || typeof token !== "string") return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf(".")) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = hmacSign(encodedPayload, secret);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object") return null;
  const payload = parsed as Partial<SignedSessionPayload>;
  if (
    typeof payload.sub !== "string" ||
    !payload.sub ||
    typeof payload.name !== "string" ||
    !payload.name ||
    !isValidRole(payload.role) ||
    typeof payload.exp !== "number" ||
    !Number.isFinite(payload.exp)
  ) {
    return null;
  }

  if (payload.exp <= nowSec) {
    return null;
  }

  return {
    username: payload.sub,
    name: payload.name,
    role: payload.role,
  };
}

export function parseCookieHeader(
  header: string | undefined
): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;

  for (const part of header.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function buildSessionSetCookie(
  token: string,
  maxAgeSeconds: number = SESSION_MAX_AGE_SECONDS
): string {
  return [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${maxAgeSeconds}`,
    "HttpOnly",
    "Secure",
    "SameSite=None",
    "Partitioned",
  ].join("; ");
}

export function buildClearSessionCookie(): string {
  return [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    "Secure",
    "SameSite=None",
    "Partitioned",
  ].join("; ");
}
