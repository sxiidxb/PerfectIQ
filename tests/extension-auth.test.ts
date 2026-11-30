import assert from "node:assert/strict";
import test from "node:test";
import {
  createDeviceId,
  exchangePairingCode,
  formatPairingCode,
  isExtensionAccount,
  normalizePairingCode,
  readExtensionAuthConfig,
} from "../shared/extensionAuth.ts";

const config = { url: "https://project.supabase.co", anonKey: "public-anon-key" };
const account = {
  email: "creator@example.com",
  displayName: "Creator",
  deviceId: "piq-device-12345678",
  pairedAt: Date.now(),
};

test("extension auth accepts only public HTTPS Supabase config", () => {
  assert.deepEqual(readExtensionAuthConfig(" https://project.supabase.co/ ", config.anonKey), config);
  assert.equal(readExtensionAuthConfig("http://project.supabase.co", config.anonKey), null);
  assert.equal(readExtensionAuthConfig("https://project.supabase.co", "sb_secret_hidden"), null);
  assert.equal(readExtensionAuthConfig("https://project.supabase.co?key=x", config.anonKey), null);
  assert.equal(readExtensionAuthConfig("", config.anonKey), null);
});

test("pairing codes normalize without accepting ambiguous display text", () => {
  assert.equal(normalizePairingCode(" abcde-fghjk "), "ABCDEFGHJK");
  assert.equal(formatPairingCode("abcdefghjk"), "ABCDE FGHJK");
  assert.equal(formatPairingCode("abcd"), "ABCD");
});

test("device identifiers and paired accounts are shape checked", () => {
  assert.match(createDeviceId(), /^piq-[0-9a-f-]{36}$/);
  assert.equal(isExtensionAccount(account), true);
  assert.equal(isExtensionAccount({ ...account, deviceId: "short" }), false);
  assert.equal(isExtensionAccount({ ...account, pairedAt: Number.NaN }), false);
  assert.equal(isExtensionAccount({ ...account, deviceLabel: "Work laptop" }), true);
  assert.equal(isExtensionAccount({ ...account, deviceLabel: null }), true);
  assert.equal(isExtensionAccount({ ...account, deviceLabel: "x".repeat(49) }), false);
  assert.equal(isExtensionAccount({ ...account, deviceLabel: 5 }), false);
});

test("pairing exchange sends the normalized code and validates the token", async () => {
  const originalFetch = globalThis.fetch;
  let request: { url: string; init?: RequestInit } | undefined;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    request = { url: String(input), init };
    return new Response(JSON.stringify({ account, deviceToken: "x".repeat(43) }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as unknown as typeof fetch;

  try {
    const result = await exchangePairingCode(config, "abcde-fghjk", account.deviceId);
    assert.ok(request);
    assert.equal(result.account.email, account.email);
    assert.equal(request.url, "https://project.supabase.co/functions/v1/perfectiq-pair");
    assert.equal(request.init?.credentials, "omit");
    assert.deepEqual(JSON.parse(String(request.init?.body)), {
      action: "exchange",
      code: "ABCDEFGHJK",
      deviceId: account.deviceId,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pairing exchange rejects malformed codes and invalid service responses", async () => {
  await assert.rejects(() => exchangePairingCode(config, "bad", account.deviceId), /10-character/);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ account, deviceToken: "short" }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })) as unknown as typeof fetch;
  try {
    await assert.rejects(() => exchangePairingCode(config, "ABCDEFGHJK", account.deviceId), /invalid account/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
