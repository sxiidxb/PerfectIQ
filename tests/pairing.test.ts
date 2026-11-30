import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { PairingError, handlePairingRequest, normalizePairingCode, parsePairingInput } from "../supabase/functions/perfectiq-pair/index.ts";

test("pairing request parser implements the extension contract", () => {
  assert.deepEqual(parsePairingInput({ action: "create" }), { action: "create", deviceLabel: null });
  assert.deepEqual(parsePairingInput({ action: "exchange", code: "abcd-efghjk", deviceId: "device-12345678" }), {
    action: "exchange",
    code: "ABCDEFGHJK",
    deviceId: "device-12345678",
  });
});

test("pairing request parser rejects malformed or ambiguous values", () => {
  for (const input of [null, {}, { action: "delete" }, { action: "exchange", code: "short", deviceId: "device-12345678" }]) {
    assert.throws(() => parsePairingInput(input), PairingError);
  }
  assert.throws(() => parsePairingInput({ action: "exchange", code: "ABCDEFGHJK", deviceId: "short" }), /Device ID/);
  assert.throws(() => parsePairingInput({ action: "exchange", code: "ABCDEFGHJK", deviceId: "has spaces" }), /Device ID/);
});

test("each create request carries the name of the device it is for", () => {
  assert.deepEqual(parsePairingInput({ action: "create", deviceLabel: "  Work laptop " }), {
    action: "create",
    deviceLabel: "Work laptop",
  });
  assert.deepEqual(parsePairingInput({ action: "create", deviceLabel: "   " }), { action: "create", deviceLabel: null });
  assert.throws(() => parsePairingInput({ action: "create", deviceLabel: "x".repeat(49) }), /Device name/);
  assert.throws(() => parsePairingInput({ action: "create", deviceLabel: 42 }), /Device name/);
  assert.throws(() => parsePairingInput({ action: "create", deviceLabel: "bad\nlabel" }), /Device name/);
});

test("code normalization strips display separators without accepting extra characters", () => {
  assert.equal(normalizePairingCode(" ABCDE-FGHJK "), "ABCDEFGHJK");
  assert.equal(normalizePairingCode("ABCDE0FGHJK"), "ABCDE0FGHJK");
});

test("create validates the user JWT and stores only a code hash", async () => {
  const originalFetch = globalThis.fetch;
  const originalDeno = Reflect.get(globalThis, "Deno");
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  Object.defineProperty(globalThis, "Deno", {
    configurable: true,
    value: { env: { get: (name: string) => ({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "test-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
    })[name] } },
  });
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/auth/v1/user")) {
      return Response.json({ id: "123e4567-e89b-42d3-a456-426614174000", email: "creator@example.com" });
    }
    if (url.endsWith("/rest/v1/rpc/perfectiq_create_pairing")) return Response.json({ id: "pairing-id" });
    throw new Error(`Unexpected request: ${url}`);
  }) as typeof globalThis.fetch;
  try {
    const response = await handlePairingRequest(new Request("https://example.supabase.co/functions/v1/perfectiq-pair", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer user-jwt" },
      body: JSON.stringify({ action: "create" }),
    }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const result = await response.json() as { code: string; expiresAt: string };
    assert.match(result.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/);
    assert.ok(Date.parse(result.expiresAt) > Date.now() + 9 * 60 * 1000);
    const rpc = calls.find((call) => call.url.includes("/rpc/"));
    const body = JSON.parse(String(rpc?.init?.body)) as { p_code_hash: string; p_device_label: string | null };
    assert.equal(body.p_code_hash, createHash("sha256").update(result.code).digest("hex"));
    assert.equal(body.p_device_label, null);
    assert.notEqual(body.p_code_hash, result.code);
    assert.equal(new Headers(rpc?.init?.headers).get("authorization"), "Bearer test-service-key");
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDeno === undefined) delete (globalThis as Record<string, unknown>).Deno;
    else Object.defineProperty(globalThis, "Deno", { configurable: true, value: originalDeno });
  }
});

test("a second device code is created without touching the first", async () => {
  const originalFetch = globalThis.fetch;
  const originalDeno = Reflect.get(globalThis, "Deno");
  const creates: Array<Record<string, unknown>> = [];
  const otherCalls: string[] = [];
  Object.defineProperty(globalThis, "Deno", {
    configurable: true,
    value: { env: { get: (name: string) => ({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "test-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
    })[name] } },
  });
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) {
      return Response.json({ id: "123e4567-e89b-42d3-a456-426614174000", email: "creator@example.com" });
    }
    if (url.endsWith("/rest/v1/rpc/perfectiq_create_pairing")) {
      creates.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ id: `pairing-${creates.length}` });
    }
    otherCalls.push(url);
    throw new Error(`Unexpected request: ${url}`);
  }) as typeof globalThis.fetch;
  try {
    const request = (deviceLabel: string) => handlePairingRequest(new Request(
      "https://example.supabase.co/functions/v1/perfectiq-pair",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer user-jwt" },
        body: JSON.stringify({ action: "create", deviceLabel }),
      }
    ));
    const first = await request("Studio desktop");
    const second = await request("Travel laptop");
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    const firstBody = await first.json() as { code: string; deviceLabel: string };
    const secondBody = await second.json() as { code: string; deviceLabel: string };
    assert.equal(creates.length, 2);
    assert.equal(otherCalls.length, 0);
    assert.deepEqual(creates.map((body) => body.p_device_label), ["Studio desktop", "Travel laptop"]);
    assert.notEqual(firstBody.code, secondBody.code);
    assert.notEqual(creates[0]!.p_code_hash, creates[1]!.p_code_hash);
    assert.equal(firstBody.deviceLabel, "Studio desktop");
    assert.equal(secondBody.deviceLabel, "Travel laptop");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDeno === undefined) delete (globalThis as Record<string, unknown>).Deno;
    else Object.defineProperty(globalThis, "Deno", { configurable: true, value: originalDeno });
  }
});

test("exchange returns the raw device token once while storing its hash", async () => {
  const originalFetch = globalThis.fetch;
  const originalDeno = Reflect.get(globalThis, "Deno");
  const rpc: { body?: Record<string, unknown> } = {};
  Object.defineProperty(globalThis, "Deno", {
    configurable: true,
    value: { env: { get: (name: string) => ({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "test-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
    })[name] } },
  });
  globalThis.fetch = (async (input, init) => {
    assert.ok(String(input).endsWith("/rest/v1/rpc/perfectiq_exchange_pairing"));
    rpc.body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return Response.json({ email: "creator@example.com", display_name: "Creator", paired_at: new Date().toISOString(), device_label: "Work laptop" });
  }) as typeof globalThis.fetch;
  try {
    const response = await handlePairingRequest(new Request("https://example.supabase.co/functions/v1/perfectiq-pair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "exchange", code: "ABCDEFGHJK", deviceId: "device-12345678" }),
    }));
    assert.equal(response.status, 200);
    const result = await response.json() as { account: { deviceId: string; deviceLabel: string | null }; deviceToken: string };
    assert.match(result.deviceToken, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(result.account.deviceId, "device-12345678");
    assert.equal(result.account.deviceLabel, "Work laptop");
    assert.equal(rpc.body?.p_token_hash, createHash("sha256").update(result.deviceToken).digest("hex"));
    assert.equal(rpc.body?.p_code_hash, createHash("sha256").update("ABCDEFGHJK").digest("hex"));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDeno === undefined) delete (globalThis as Record<string, unknown>).Deno;
    else Object.defineProperty(globalThis, "Deno", { configurable: true, value: originalDeno });
  }
});
