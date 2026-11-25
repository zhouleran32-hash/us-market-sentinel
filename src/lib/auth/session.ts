export const SESSION_COOKIE_NAME = "crcc_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array<ArrayBuffer> | null {
  try {
    const padded = input.replace(/-/g, "+").replace(/_/g, "/");
    const padLength = (4 - (padded.length % 4)) % 4;
    const base64 = padded + "=".repeat(padLength);
    const binary = atob(base64);
    const buffer = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

/** Constant-time password check using SHA-256 digests so lengths never leak timing. */
export async function verifyPasswordConstantTime(
  candidate: string,
  expected: string
): Promise<boolean> {
  if (!expected) return false;
  const [candHash, expHash] = await Promise.all([
    globalThis.crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    globalThis.crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const a = new Uint8Array(candHash);
  const b = new Uint8Array(expHash);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function isAuthConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const pw = env.APP_PASSWORD?.trim() ?? "";
  const secret = env.SESSION_SECRET?.trim() ?? "";
  return pw.length > 0 && secret.length >= 16;
}

export async function createSessionToken(
  secret: string,
  nowMs: number = Date.now()
): Promise<string> {
  if (secret.trim().length < 16) {
    throw new Error("SESSION_SECRET must be at least 16 characters long.");
  }
  const expiresAt = nowMs + SESSION_TTL_SECONDS * 1000;
  const payload = `v1:${expiresAt}`;
  const key = await importHmacKey(secret);
  const sigBuffer = await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  const sigB64 = toBase64Url(new Uint8Array(sigBuffer));
  return `${payload}.${sigB64}`;
}

export async function verifySessionToken(
  token: string | undefined,
  secret: string,
  nowMs: number = Date.now()
): Promise<boolean> {
  if (!token || secret.trim().length < 16) return false;
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0) return false;

  const payload = token.slice(0, dotIndex);
  const sigB64 = token.slice(dotIndex + 1);
  if (!payload.startsWith("v1:")) return false;

  const expiresAt = Number(payload.slice(3));
  if (!Number.isFinite(expiresAt) || expiresAt <= nowMs) return false;

  const sigBytes = fromBase64Url(sigB64);
  if (!sigBytes) return false;

  const key = await importHmacKey(secret);
  return globalThis.crypto.subtle.verify("HMAC", key, sigBytes, encoder.encode(payload));
}
