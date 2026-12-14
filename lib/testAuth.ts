// Password protection for the photo test (/test and its API routes).
// The cookie holds an HMAC of a fixed message keyed with TEST_PASSWORD, never
// the password itself. Changing TEST_PASSWORD signs everyone out.
// Uses Web Crypto so it runs in the proxy and in route handlers alike.

export const TEST_COOKIE = "fe_test_auth";
export const TEST_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

const encoder = new TextEncoder();

export function testPassword(): string | null {
  const p = process.env.TEST_PASSWORD;
  return p && p.length > 0 ? p : null;
}

/** The cookie value that proves someone entered the password. */
export async function tokenFor(password: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode("function-edit/test-access/v1"));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares two strings in time that doesn't depend on where they differ. */
export function safeEqual(a: string, b: string): boolean {
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < Math.max(ab.length, bb.length); i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

/** True if the request carries a valid test cookie. False if no password is set. */
export async function isTestAuthorized(request: Request): Promise<boolean> {
  const password = testPassword();
  if (!password) return false;
  const cookie = readCookie(request.headers.get("cookie"), TEST_COOKIE);
  if (!cookie) return false;
  return safeEqual(cookie, await tokenFor(password));
}
