import assert from "node:assert/strict";
import test from "node:test";
import {
  formatPairingCode,
  normalizeEmail,
  normalizePairingCode,
  parseStoredSession,
  readAuthCallback,
  readSupabaseConfig,
  sessionFromResponse,
  sessionIsExpired,
} from "../src/lib/auth.ts";

test("Supabase config requires both public values and a valid URL", () => {
  assert.equal(readSupabaseConfig({}), null);
  assert.equal(readSupabaseConfig({ VITE_SUPABASE_URL: "https://example.supabase.co", VITE_SUPABASE_ANON_KEY: "" }), null);
  assert.equal(readSupabaseConfig({ VITE_SUPABASE_URL: "not a url", VITE_SUPABASE_ANON_KEY: "anon" }), null);
  assert.equal(readSupabaseConfig({ VITE_SUPABASE_URL: "http://example.com", VITE_SUPABASE_ANON_KEY: "anon" }), null);
  assert.deepEqual(readSupabaseConfig({
    VITE_SUPABASE_URL: " https://example.supabase.co/ ",
    VITE_SUPABASE_ANON_KEY: " public-anon-key ",
  }), { url: "https://example.supabase.co", anonKey: "public-anon-key" });
  assert.deepEqual(readSupabaseConfig({
    VITE_SUPABASE_URL: "http://127.0.0.1:54321",
    VITE_SUPABASE_ANON_KEY: "local-anon-key",
  }), { url: "http://127.0.0.1:54321", anonKey: "local-anon-key" });
});

test("service-role keys are rejected from browser config", () => {
  const payload = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
  assert.equal(readSupabaseConfig({
    VITE_SUPABASE_URL: "https://example.supabase.co",
    VITE_SUPABASE_ANON_KEY: `header.${payload}.signature`,
  }), null);
  assert.equal(readSupabaseConfig({
    VITE_SUPABASE_URL: "https://example.supabase.co",
    VITE_SUPABASE_ANON_KEY: "sb_secret_not-for-browsers",
  }), null);
});

test("email normalization rejects malformed input", () => {
  assert.equal(normalizeEmail("  Creator@Example.com "), "creator@example.com");
  assert.equal(normalizeEmail("missing-at.example.com"), null);
  assert.equal(normalizeEmail("a@b"), null);
  assert.equal(normalizeEmail("two words@example.com"), null);
});

test("stored sessions are shape-checked and expiry uses a safety margin", () => {
  const now = 1_800_000_000_000;
  const session = sessionFromResponse({
    access_token: "access",
    refresh_token: "refresh",
    expires_in: 3600,
  }, now);
  assert.deepEqual(session, { accessToken: "access", refreshToken: "refresh", expiresAt: now + 3_600_000 });
  assert.equal(sessionIsExpired(session!, now + 3_560_000), false);
  assert.equal(sessionIsExpired(session!, now + 3_580_000), true);
  assert.deepEqual(parseStoredSession(JSON.stringify(session)), session);
  assert.equal(parseStoredSession("not-json"), null);
  assert.equal(parseStoredSession(JSON.stringify({ accessToken: "access" })), null);
});

test("magic-link callbacks support PKCE and implicit hash tokens", () => {
  assert.deepEqual(readAuthCallback("?code=pkce-code", ""), { kind: "pkce", code: "pkce-code" });
  const implicit = readAuthCallback("", "#access_token=access&refresh_token=refresh&expires_in=3600&token_type=bearer", 1000);
  assert.deepEqual(implicit, {
    kind: "implicit",
    session: { accessToken: "access", refreshToken: "refresh", expiresAt: 3_601_000 },
  });
  const routed = readAuthCallback("", "#/account#access_token=access&refresh_token=refresh&expires_at=2000", 1000);
  assert.equal(routed?.kind, "implicit");
  assert.equal(readAuthCallback("?error_code=otp_expired", "")?.kind, "error");
  assert.equal(readAuthCallback("", "#/account"), null);
});

test("pairing codes have an unambiguous normalized format", () => {
  assert.equal(normalizePairingCode(" abcd-efghjk "), "ABCDEFGHJK");
  assert.equal(formatPairingCode("abcdefghjk"), "ABCDE FGHJK");
});
