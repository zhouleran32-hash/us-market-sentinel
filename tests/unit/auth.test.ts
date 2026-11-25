import { describe, expect, it } from "vitest";
import {
  createSessionToken,
  isAuthConfigured,
  verifyPasswordConstantTime,
  verifySessionToken,
} from "@/lib/auth/session";

const TEST_SECRET = "super-secret-signing-key-for-unit-tests-2026";

describe("authentication and session tokens", () => {
  it("verifies matching passwords and rejects mismatches", async () => {
    expect(await verifyPasswordConstantTime("my-strong-pw", "my-strong-pw")).toBe(true);
    expect(await verifyPasswordConstantTime("wrong-pw", "my-strong-pw")).toBe(false);
    expect(await verifyPasswordConstantTime("my-strong-pw", "")).toBe(false);
  });

  it("checks required environment variables safely", () => {
    expect(isAuthConfigured({ APP_PASSWORD: "abc", SESSION_SECRET: "1234567890123456" })).toBe(
      true
    );
    expect(isAuthConfigured({ APP_PASSWORD: "", SESSION_SECRET: "1234567890123456" })).toBe(false);
    expect(isAuthConfigured({ APP_PASSWORD: "abc", SESSION_SECRET: "too-short" })).toBe(false);
  });

  it("creates and validates signed tokens and rejects tampering or expiry", async () => {
    const now = 1_760_000_000_000;
    const token = await createSessionToken(TEST_SECRET, now);

    expect(await verifySessionToken(token, TEST_SECRET, now + 1000)).toBe(true);
    expect(await verifySessionToken(token, "wrong-secret-key-00000", now + 1000)).toBe(false);

    // Tamper last character of signature
    const tampered = `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`;
    expect(await verifySessionToken(tampered, TEST_SECRET, now + 1000)).toBe(false);

    // Expired after 8 days
    const eightDaysMs = 8 * 24 * 60 * 60 * 1000;
    expect(await verifySessionToken(token, TEST_SECRET, now + eightDaysMs)).toBe(false);
  });
});
